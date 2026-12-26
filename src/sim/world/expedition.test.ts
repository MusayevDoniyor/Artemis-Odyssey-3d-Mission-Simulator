import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { flatGround, tiledGround } from '../lunar/ground';
import { NO_INPUT, type Assist } from '../lunar/mission';
import { ATLAS } from '../../moon/content';
import { Expedition, type ExSite, type ExStep } from './expedition';
import type { Nav } from './nav';
import { decodeGlobe, makeSite } from './terrainMaker';
import { WORLDS, type WorldId } from './worlds';

const flat = (world: WorldId): ExSite => ({ ground: flatGround, elevation: 0, world });
function runTo(m: Expedition, step: ExStep, limit = 900): void {
  for (let t = 0; t < limit && m.step !== step && !m.result; t += 0.05) m.advance(0.05);
}
const PLACES: Record<WorldId, Array<[number, number]>> = {
  moon: [[0.67, 23.47], [-43.3, -11.4]], mars: [[-4.6, 137.4], [18.65, -133.8]], mercury: [[31, 162], [-60, 20]],
  venus: [[-7.5, -57], [65, 3]], ceres: [[19.8, -120.7], [-10.5, -44]], pluto: [[25, 175], [-5, 160]],
};

for (const id of Object.keys(WORLDS) as WorldId[]) {
  test(`the autopilot lands on ${id} at every tried place, takes off again and leaves`, () => {
    const map = decodeGlobe(inflateSync(readFileSync(new URL(`../../../public/assets/worlds/${id}.bin`, import.meta.url))), id);
    for (const [lat, lon] of PLACES[id]) {
      const { tiles, file } = makeSite(map, id, lat, lon);
      const m = new Expedition('free', 'cadet', { ground: tiledGround(tiles), elevation: file.elevation, world: id });
      m.action();
      const landed = id === 'venus' ? 'aboard' : 'surface';
      runTo(m, landed);
      assert.equal(m.step, landed, `${lat},${lon}: ${m.loss} ${JSON.stringify(m.touchdown)} target slope ${m.slopeAt(...m.target)}`);
      assert.ok(m.time < 400, `took ${m.time} s`);
      m.step = 'aboard';
      const from = m.body.under(m.craft.p)[0];
      m.action();
      for (let t = 0; t < 30; t += 0.05) m.advance(0.05, { ...NO_INPUT, x: 1 });
      assert.ok(m.clearance > 25, `flying at ${m.clearance} m`);
      assert.ok(m.body.under(m.craft.p)[0] - from > 90, `moved ${m.body.under(m.craft.p)[0] - from} m`);
      m.action();
      runTo(m, landed);
      assert.equal(m.step, landed, `second landing: ${m.loss} ${JSON.stringify(m.touchdown)}`);
      m.step = 'aboard';
      m.leave();
      runTo(m, 'done');
      assert.ok(m.result!.success && m.clearance > 100);
    }
  });
}

test('the ring can be put on ground above the craft', () => {
  const cliff = { height: (x: number) => (x > 60 ? 400 : 0) };
  const m = new Expedition('free', 'cadet', { ground: cliff, elevation: 0, world: 'mars' });
  m.action();
  runTo(m, 'approach');
  m.target = [150, 0];
  runTo(m, 'surface');
  assert.equal(m.step, 'surface', `${m.loss} at ${m.clearance} m`);
  assert.ok(m.landed![0] > 60);
});

const mars = (assist: Assist) => new Expedition('mars', assist, flat('mars'));
test('Mars: heat shield, parachute and rockets bring Perseverance to the site', () => {
  const m = mars('cadet');
  m.action();
  runTo(m, 'chute');
  assert.ok(m.maxG > 7 && m.maxG < 14, `${m.maxG} g`);
  assert.ok(m.clearance > 6_000 && m.clearance < 14_000, `parachute at ${m.clearance} m`);
  runTo(m, 'braking');
  assert.ok(m.speed > 55 && m.speed < 110, `${m.speed} m/s before the rockets`);
  runTo(m, 'surface');
  assert.equal(m.step, 'surface', `${m.loss} ${JSON.stringify(m.touchdown)}`);
  assert.ok(m.touchdown!.vertical < 1.6 && Math.hypot(...m.landed!) < 60);
  assert.ok(m.craft.prop > 60, `${m.craft.prop} kg left`);
});
test('Mars: opening the parachute too early tears it, never opening it ends in a crash', () => {
  const early = mars('engineer');
  early.action();
  while (early.mach > 2.6) early.advance(0.05);
  early.action();
  assert.equal(early.loss, 'torn');
  const never = mars('engineer');
  never.action();
  runTo(never, 'done');
  assert.equal(never.loss, 'crash');
});
test('an expedition restored from a checkpoint continues the same way', () => {
  const a = mars('cadet');
  a.action();
  runTo(a, 'approach');
  const b = Expedition.restore(JSON.parse(JSON.stringify(a.snapshot())), flat('mars'));
  runTo(a, 'surface');
  runTo(b, 'surface');
  assert.deepEqual(b.landed, a.landed);
});

test('the ship lands apart from an old lander, which can be looked at once and stops a rover', () => {
  const m = new Expedition('free', 'cadet', { ground: flatGround, elevation: 0, world: 'moon', relic: 'apollo11' });
  const { x, z } = m.relic!;
  const off = () => Math.hypot(m.target[0] - x, m.target[1] - z);
  assert.ok(off() >= 60 && off() < 90, `${off()} m away`);
  m.action();
  runTo(m, 'approach');
  m.target = [x, z];
  m.action();
  assert.ok(off() >= 60, `the flat spot is ${off()} m away`);
  runTo(m, 'surface');
  const s = m.surface!;
  assert.ok(s.finds.every((f) => Math.hypot(f.x - x, f.z - z) >= 25) && !s.atRelic);
  Object.assign(s.rover, { x: x - 12, z, yaw: 0 });
  s.riding = true;
  for (let t = 0; t < 12; t += 0.05) m.advance(0.05, { ...NO_INPUT, walk: 1 });
  assert.ok(Math.hypot(s.rover.x - x, s.rover.z - z) > 4.4, 'went through the lander');
  assert.ok(s.atRelic);
  m.action();
  assert.ok(!s.atRelic && s.relic!.done);
  assert.deepEqual(m.found, ['apollo11']);
});
test('places without an old lander have none', () => {
  assert.equal(new Expedition('free', 'cadet', { ground: flatGround, elevation: 0, world: 'moon' }).relic, null);
});

test('beside an old lander nothing is set down inside it, and landing on it is refused', () => {
  for (let i = 0; i < 8; i++) {
    const m = new Expedition('free', 'cadet', { ground: flatGround, elevation: 0, world: 'moon', relic: 'apollo11' });
    const { x, z } = m.relic!;
    m.action();
    runTo(m, 'approach');
    m.target = [x + Math.cos(i * 0.785) * 20, z + Math.sin(i * 0.785) * 20];
    assert.ok(m.crowded(...m.target));
    runTo(m, 'surface');
    const s = m.surface!;
    const all: Array<[number, number]> = [[s.rover.x, s.rover.z], [s.other!.rover.x, s.other!.rover.z], s.mate, [s.flag.x, s.flag.z]];
    for (const [a, b] of all) assert.ok(Math.hypot(a - x, b - z) > 5, `${i}: ${Math.hypot(a - x, b - z)} m from the old lander`);
  }
  const m = new Expedition('free', 'cadet', { ground: flatGround, elevation: 0, world: 'moon', relic: 'apollo11' });
  m.action();
  runTo(m, 'approach');
  m.target = [m.relic!.x, m.relic!.z];
  runTo(m, 'surface');
  assert.equal(m.loss, 'relic');
});
test('all six Apollo landers can be visited', () => {
  const map = decodeGlobe(inflateSync(readFileSync(new URL('../../../public/assets/worlds/moon.bin', import.meta.url))), 'moon');
  const sites = ATLAS.moon.places.filter((p) => p.relic);
  assert.equal(sites.length, 6);
  for (const { name, lat, lon, relic } of sites) {
    const { tiles, file } = makeSite(map, 'moon', lat, lon);
    const m = new Expedition('free', 'cadet', { ground: tiledGround(tiles), elevation: file.elevation, world: 'moon', relic });
    const { x, z } = m.relic!;
    m.action();
    runTo(m, 'surface');
    assert.equal(m.step, 'surface', `${name}: ${m.loss}`);
    const s = m.surface!;
    const off = Math.hypot(m.landed![0] - x, m.landed![1] - z);
    assert.ok(off >= 55 && off < 250, `${name}: ${off} m away`);
    const { map: ways } = s as unknown as { map: Nav };
    const field = ways.field(...m.landed!);
    const way = Math.min(...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ways.cost(field, x + Math.cos(i * 0.785) * 8, z + Math.sin(i * 0.785) * 8)));
    assert.ok(way < 1600, `${name}: no way there, cost ${way}`);
    assert.equal(s.finds.length, 3, name);
  }
});
