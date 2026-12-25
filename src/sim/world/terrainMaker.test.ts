import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { footing, tiledGround } from '../lunar/ground';
import { decodeGlobe, globeHeight, makeSite } from './terrainMaker';
import type { WorldId } from './worlds';

export const globe = (id: WorldId) => decodeGlobe(inflateSync(readFileSync(new URL(`../../../public/assets/worlds/${id}.bin`, import.meta.url))), id);

test('known landmarks stand where they should on the height maps', () => {
  const at = (id: WorldId, lat: number, lon: number) => globeHeight(globe(id), lat, lon);
  assert.ok(at('mars', 18.65, -133.8) > 18_000, 'Olympus Mons');
  assert.ok(at('mars', -42.4, 70.5) < -6000, 'Hellas');
  assert.ok(at('venus', 65.2, 3.3) > 8000, 'Maxwell Montes');
  assert.ok(at('moon', -43.3, -10.5) < at('moon', -43.3, -9) - 4000, 'Tycho: the floor lies far below the rim');
  assert.ok(at('pluto', 25, 175) < at('pluto', -16, 176) - 2000, 'Sputnik Planitia');
});
test('a landing area is level at its centre, joined without steps, and takes seconds to make', () => {
  const start = performance.now();
  const { tiles } = makeSite(globe('mars'), 'mars', -5.4, 137.8);
  const took = performance.now() - start;
  assert.ok(took < 15_000, `${took} ms`);
  const ground = tiledGround(tiles);
  assert.ok(Math.abs(ground.height(0, 0)) < 0.01);
  for (const t of tiles.slice(0, 4)) {
    const e = (t.size / 2 - 2) * t.cell;
    for (const z of [-0.7 * e, 0, 0.5 * e]) assert.ok(Math.abs(ground.height(e - 0.01, z) - ground.height(e + 0.01, z)) < t.cell * 0.12, `step at ${e}`);
  }
  assert.ok(footing(ground, 0, 0, 5).slope < 12);
});
