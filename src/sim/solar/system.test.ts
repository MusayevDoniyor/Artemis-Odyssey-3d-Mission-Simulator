import assert from 'node:assert/strict';
import test from 'node:test';
import { BODIES, between, pathOf, placeOf, type BodyId } from './system';

const DAY = 86_400_000;
/** Day nearest `near` when Earth passes between the Sun and the planet. */
function opposition(id: BodyId, near: number): number {
  let best = [Infinity, 0];
  for (let d = -60; d <= 60; d += 0.25) {
    const t = near + d * DAY;
    const a = placeOf('earth', t).at;
    const b = placeOf(id, t).at;
    const gap = Math.abs(Math.atan2(a[0] * b[2] - a[2] * b[0], a[0] * b[0] + a[2] * b[2]));
    if (gap < best[0]) best = [gap, d];
  }
  return best[1];
}
test('oppositions fall within three days of the almanac', () => {
  for (const [id, y, m, d] of [['mars', 2025, 0, 16], ['mars', 2027, 1, 19], ['jupiter', 2026, 0, 10], ['saturn', 2026, 9, 4]] as const) {
    const off = opposition(id, Date.UTC(y, m, d, 12));
    assert.ok(Math.abs(off) < 3, `${id} ${y}: off by ${off} days`);
  }
});
test('Earth is nearest the Sun in early January', () => {
  const sun = placeOf('sun', 0).at;
  const jan = between(placeOf('earth', Date.UTC(2027, 0, 3)).at, sun);
  const jul = between(placeOf('earth', Date.UTC(2027, 6, 5)).at, sun);
  assert.ok(Math.abs(jan - 0.983) < 0.001 && Math.abs(jul - 1.017) < 0.001, `${jan} ${jul}`);
});
test('Earth moves at about 30 km/s and every path closes', () => {
  assert.ok(Math.abs(placeOf('earth', Date.now()).speed - 29.8) < 0.6);
  for (const id of BODIES.slice(1)) {
    const p = pathOf(id, 64);
    assert.ok(between(p[0], p[64]) < 0.02 * between(p[0], p[32]), id);
  }
});
