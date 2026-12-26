import test from 'node:test';
import assert from 'node:assert/strict';
import { behind } from './look';

/** Bearing of the view of a camera that looks back at what it stands behind; larger is further right. */
const bearing = (h: number, tilt: number) => { const [x, , z] = behind(h, tilt); return Math.atan2(-z, -x); };

test('a larger heading turns the view right and more tilt lifts the camera, from every side', () => {
  for (let h = -3; h < 3; h += 0.5) {
    for (const tilt of [-1, 0, 1]) {
      const turn = bearing(h + 0.1, tilt) - bearing(h, tilt);
      assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)) - 0.1) < 1e-9);
      assert.ok(behind(h, tilt + 0.1)[1] > behind(h, tilt)[1]);
      assert.ok(Math.abs(Math.hypot(...behind(h, tilt)) - 1) < 1e-9);
    }
  }
});
