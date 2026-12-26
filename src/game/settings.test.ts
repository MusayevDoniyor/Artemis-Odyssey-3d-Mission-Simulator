import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, readSettings } from './settings';

test('stored settings come back, and damaged ones fall back to normal', () => {
  const mine = { ...DEFAULTS, muted: true, music: 0, sound: 0.25, quality: 'low' as const, mouse: 1.8, invert: true, shake: false, fps: true, text: 1.3, keys: { KeyW: 'KeyI' }, level: 'hard' as const };
  assert.deepEqual(readSettings(JSON.stringify(mine)), mine);
  for (const raw of [null, '', '{', 'null', '[]', '{"music":"loud","sound":7,"mouse":-1,"quality":"ultra","shake":"no","text":9,"level":"insane","keys":{"KeyW":"KeyA"}}']) assert.deepEqual(readSettings(raw), DEFAULTS);
});
