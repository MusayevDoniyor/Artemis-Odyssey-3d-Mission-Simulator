import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, readSettings } from './settings';

test('stored settings come back, and damaged ones fall back to normal', () => {
  const mine = { ...DEFAULTS, muted: true, music: 0, sound: 0.25, quality: 'low' as const, mouse: 1.8, invert: true, shake: false, fps: true };
  assert.deepEqual(readSettings(JSON.stringify(mine)), mine);
  for (const raw of [null, '', '{', 'null', '[]', '{"music":"loud","sound":7,"mouse":-1,"quality":"ultra","shake":"no"}']) assert.deepEqual(readSettings(raw), DEFAULTS);
});
