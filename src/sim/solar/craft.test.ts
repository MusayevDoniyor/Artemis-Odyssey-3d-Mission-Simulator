import assert from 'node:assert/strict';
import test from 'node:test';
import { SINCE, trail, whereIs, type StopId } from './craft';
import { AU_KM, between, LAST_DAY, type Vec } from './system';

const SUN: Vec = [0, 0, 0];
const gap = (a: StopId, b: StopId, time: number) => between(whereIs(a, time).at, whereIs(b, time).at);

test('both Voyagers are as far and as fast as JPL says for the end of 2026', () => {
  const now = Date.UTC(2026, 11, 27);
  for (const [id, far, speed] of [['voyager1', 172.78, 16.92], ['voyager2', 144.8, 15.26]] as const) {
    const p = whereIs(id, now);
    assert.ok(Math.abs(between(p.at, SUN) - far) < 0.05, `${id} at ${between(p.at, SUN)} AU`);
    assert.ok(Math.abs(p.speed - speed) < 0.05, `${id} at ${p.speed} km/s`);
  }
});
test('the Voyagers start at Earth and pass the planets of this map on the right days', () => {
  assert.ok(gap('voyager1', 'earth', SINCE.voyager1) < 0.05 && gap('voyager2', 'earth', SINCE.voyager2) < 0.05);
  for (const [craft, planet, day] of [
    ['voyager1', 'jupiter', Date.UTC(1979, 2, 5)], ['voyager1', 'saturn', Date.UTC(1980, 10, 12)], ['voyager2', 'jupiter', Date.UTC(1979, 6, 9)],
    ['voyager2', 'saturn', Date.UTC(1981, 7, 26)], ['voyager2', 'uranus', Date.UTC(1986, 0, 24)], ['voyager2', 'neptune', Date.UTC(1989, 7, 25)],
  ] as const) assert.ok(gap(craft, planet, day) < 0.35, `${craft} passes ${planet} at ${gap(craft, planet, day)} AU`);
});
test('Webb stays about 1.5 million km outside Earth, where JPL has it', () => {
  // From JPL Horizons, in AU from the centre of Earth, turned to the axes of the map.
  for (const [day, jpl] of [
    [Date.UTC(2023, 6, 6), [0.001752, -0.003024, 0.011177]], [Date.UTC(2025, 2, 7), [-0.007079, 0.001503, -0.004307]],
    [Date.UTC(2026, 11, 7), [0.001838, -0.002357, -0.010952]], [Date.UTC(2027, 7, 4), [0.0018, 0.000146, 0.01012]],
  ] as Array<[number, Vec]>) {
    const e = whereIs('earth', day).at;
    const w = whereIs('webb', day).at;
    const off = between([w[0] - e[0], w[1] - e[1], w[2] - e[2]], jpl) * AU_KM;
    assert.ok(off < 150_000, `${new Date(day).toISOString()}: ${off} km off`);
  }
  for (let d = 0; d < 400; d += 10) {
    const t = Date.UTC(2026, 0, 1 + d);
    const km = gap('webb', 'earth', t) * AU_KM;
    assert.ok(km > 1.1e6 && km < 1.9e6, `${km} km`);
    assert.ok(between(whereIs('webb', t).at, SUN) > between(whereIs('earth', t).at, SUN));
  }
});
test('the way of a Voyager has no jumps', () => {
  for (const id of ['voyager1', 'voyager2'] as const) {
    const points = trail(id, LAST_DAY);
    assert.ok(points.length < 500);
    points.slice(1).forEach((p, i) => assert.ok(between(p.at, points[i].at) < 5, `${id} ${new Date(p.time).toISOString()}`));
  }
});
