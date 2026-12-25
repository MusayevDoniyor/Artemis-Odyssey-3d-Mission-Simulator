import assert from 'node:assert/strict';
import test from 'node:test';
import { airAt, Dive, forecast, GIANTS, heightOf, PROBE, type DiveStep, type GiantId } from './giants';

const IDS = Object.keys(GIANTS) as GiantId[];
function runTo(m: Dive, step: DiveStep): void {
  for (let i = 0; i < 90_000 && m.step !== step && !m.result; i++) m.advance(0.1);
}
test('air matches the fact sheets at 1 bar and has no jumps', () => {
  for (const id of IDS) {
    const p = GIANTS[id];
    assert.ok(Math.abs(airAt(p, 0).bar - 1) < 1e-6 && Math.abs(airAt(p, 0).t - p.t1) < 1e-6);
    for (let z = -200_000; z < 600_000; z += 500) {
      const [a, b] = [airAt(p, z), airAt(p, z + 500)];
      assert.ok(b.bar < a.bar && b.bar > a.bar * 0.9, `${id} at ${z}`);
    }
  }
  assert.ok(Math.abs(airAt(GIANTS.jupiter, 0).rho - 0.16) < 0.01);
});
test('Jupiter entry is close to what Galileo felt', () => {
  const s = new Dive('jupiter');
  s.angle = 8.4;
  s.release();
  assert.ok(Math.abs(s.s.v - 47_400) < 500, `${s.s.v}`);
  const { peak } = forecast(GIANTS.jupiter, 8.4);
  assert.ok(peak > 180 && peak < 290, `${peak} g`);
});
for (const id of IDS) {
  test(`${id}: the main button alone reaches the depths`, () => {
    const m = new Dive(id);
    assert.equal(m.plan.ok, false);
    m.action();
    assert.ok(m.plan.ok);
    m.action();
    runTo(m, 'chute');
    assert.equal(m.step, 'chute', m.result?.loss);
    m.action();
    for (let i = 0; i < 50; i++) m.advance(0.1);
    m.action();
    while (!m.result && !m.cutNow) m.advance(1);
    if (!m.result) m.action();
    runTo(m, 'done');
    assert.ok(m.result!.success);
    assert.deepEqual(m.tasted, [true, true, true]);
    assert.ok(m.result!.score >= 85, `${m.result!.score}`);
  });
}
test('wrong choices lose the probe for the reason they should', () => {
  const steep = new Dive('jupiter');
  steep.angle = 20;
  steep.release();
  runTo(steep, 'done');
  assert.equal(steep.result!.loss, 'crushedByG');
  const flat = new Dive('jupiter');
  flat.angle = 1;
  flat.release();
  runTo(flat, 'done');
  assert.equal(flat.result!.loss, 'skipped');
  const late = new Dive('saturn');
  late.action();
  late.action();
  runTo(late, 'done');
  assert.equal(late.result!.loss, 'lateChute');
});
test('cutting the parachute early misses the layers but is much faster', () => {
  const m = new Dive('jupiter');
  m.action();
  m.action();
  runTo(m, 'chute');
  m.action();
  m.action();
  m.action();
  runTo(m, 'done');
  assert.ok(m.tasted.includes(false) && m.battery > PROBE.battery / 2);
  assert.ok(heightOf(GIANTS.jupiter, 22) < -100_000);
});
