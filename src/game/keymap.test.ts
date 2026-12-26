import test from 'node:test';
import assert from 'node:assert/strict';
import { bind, JOBS, jobOf, keyFor, readKeys, type KeyMap } from './keymap';

test('a moved key does its job, and its old key does nothing', () => {
  const map = bind({}, 'KeyW', 'KeyI');
  assert.equal(jobOf(map, 'KeyI'), 'KeyW');
  assert.equal(jobOf(map, 'KeyW'), '');
  assert.equal(jobOf(map, 'Space'), 'Space');
  assert.deepEqual(bind(map, 'KeyW', 'KeyW'), {});
});

test('taking a used key swaps the two jobs, and no job ever loses its key', () => {
  let map: KeyMap = bind({}, 'KeyW', 'KeyF');
  assert.deepEqual(map, { KeyW: 'KeyF', KeyF: 'KeyW' });
  const keys = ['KeyI', 'KeyF', 'KeyA', 'Digit7', 'KeyI', 'KeyW', 'Comma', 'KeyR'];
  JOBS.forEach(([code], i) => { map = bind(map, code, keys[i % keys.length]); });
  const used = JOBS.map(([code]) => keyFor(map, code));
  assert.equal(new Set(used).size, JOBS.length);
  for (const [code] of JOBS) assert.equal(jobOf(map, keyFor(map, code)), code);
  assert.deepEqual(readKeys(JSON.parse(JSON.stringify(map))), map);
});

test('fixed keys cannot be taken, and damaged maps are dropped', () => {
  for (const key of ['Space', 'Escape', 'KeyO', 'KeyP', 'ShiftLeft', 'ArrowUp', 'Tab', 'Enter', 'F5']) assert.deepEqual(bind({}, 'KeyW', key), {});
  for (const kept of [null, 7, [], { KeyW: 'KeyA' }, { KeyW: 5 }, { KeyO: 'KeyI' }, { KeyW: 'Space' }]) assert.deepEqual(readKeys(kept), {});
});
