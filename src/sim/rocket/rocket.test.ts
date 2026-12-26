import assert from 'node:assert/strict';
import test from 'node:test';
import { plan, RocketFlight, steer } from './flight';
import { build, deltaV, FIRST_DESIGN, liftoffMass, ROCKETS, thrustToWeight } from './spec';

for (const spec of ROCKETS) {
  test(`${spec.name} reaches orbit on its autopilot`, () => {
    const { flight: f } = plan(spec);
    const say = `t ${f.t.toFixed()} alt ${(f.altitude / 1000).toFixed()} vt ${f.vt.toFixed()} vr ${f.vr.toFixed()} stage ${f.stage} left ${f.prop.map((p) => (p / 1000).toFixed())} maxG ${f.maxG.toFixed(1)}`;
    assert.equal(f.result?.success, true, `${JSON.stringify(f.result)} ${say} dv ${deltaV(spec).toFixed()} twr ${thrustToWeight(spec).toFixed(2)}`);
    assert.ok(f.maxG < 7, say);
    assert.ok(f.apogee < 300_000, `untidy orbit up to ${(f.apogee / 1000).toFixed()} km`);
    assert.ok(thrustToWeight(spec) > 1.1 && thrustToWeight(spec) < 1.7, `push to weight ${thrustToWeight(spec)}`);
  });
}

test('liftoff masses match the published ones', () => {
  const real: Record<string, number> = { sls: 2_600, saturn: 2_950, falcon: 549, heavy: 1_420, soyuz: 312, ariane: 860, longmarch: 852, starship: 5_400 };
  for (const r of ROCKETS.filter((x) => real[x.id])) assert.ok(Math.abs(liftoffMass(r) / 1000 / real[r.id] - 1) < 0.06, `${r.name}: ${(liftoffMass(r) / 1000).toFixed()} t`);
});

test('the first design in the builder flies', () => {
  assert.equal(plan(build(FIRST_DESIGN)).flight.result?.success, true);
});

test('too few engines leave the rocket on the pad', () => {
  assert.equal(new RocketFlight(build({ ...FIRST_DESIGN, engines: 3 })).result?.failure, 'weak');
});

test('too heavy a load runs out of fuel before orbit', () => {
  const r = build({ ...FIRST_DESIGN, load: 3, tank: 1, upperTank: 0 });
  assert.ok(deltaV(r) < 9_000);
  assert.ok(['empty', 'impact'].includes(plan(r).flight.result!.failure!));
});

test('turning over hard in thick air breaks the rocket', () => {
  const f = new RocketFlight(ROCKETS[2]);
  while (!f.result) f.step(f.t < 45 ? steer(f) : { turn: 1, throttle: 0 }, 0.05);
  assert.equal(f.result.failure, 'aero');
});

test('Falcon Heavy keeps fuel in its core until the boosters are gone', () => {
  const f = new RocketFlight(ROCKETS.find((r) => r.id === 'heavy')!);
  while (f.order !== 'boosters') f.step(steer(f), 0.1);
  const { spec } = f;
  assert.ok(f.prop[0] / spec.stages[0].prop > 0.3, `core ${(f.prop[0] / 1000).toFixed()} t left`);
});

test('boosters give a rocket more speed', () => {
  assert.ok(deltaV(build({ ...FIRST_DESIGN, straps: 4 })) > deltaV(build(FIRST_DESIGN)) + 300);
});
