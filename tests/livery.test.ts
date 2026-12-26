import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { FLAGS, flagOf } from '../src/hangar/flags';
import { BUILT, COLORS, randomLivery, readLivery, TEXT_MAX } from '../src/hangar/livery';

test('without a stored look everything carries Uzbekistan', () => {
  assert.deepEqual(readLivery(undefined), BUILT);
  assert.equal(readLivery(null).text, 'UZBEKISTAN');
  assert.equal(readLivery('broken').flag, 'uz');
});
test('a stored look comes back, and empty text stays empty', () => {
  const look = { ...BUILT, flag: 'uz', text: 'UZBEKISTAN', small: '', body: 0xffffff, pattern: 'rings' as const };
  assert.deepEqual(readLivery(JSON.parse(JSON.stringify(look))), look);
  assert.equal(readLivery({ text: '', flag: '' }).text, '');
  assert.equal(readLivery({ text: '', flag: '' }).flag, '');
});
test('damaged values fall back one by one', () => {
  const look = readLivery({ flag: 'nowhere', body: 1e9, upper: 'red', emblem: 'cat', text: 'X'.repeat(99), finish: 'gloss' });
  assert.equal(look.flag, 'uz');
  assert.equal(look.body, -1);
  assert.equal(look.upper, -1);
  assert.equal(look.emblem, 'none');
  assert.equal(look.text.length, TEXT_MAX);
  assert.equal(look.finish, 'gloss');
});
test('a random look keeps words and flag and never hides its pattern', () => {
  const mine = { ...BUILT, flag: 'uz', text: 'TOSHKENT' };
  for (let i = 0; i < 200; i++) {
    const look = randomLivery(mine);
    assert.equal(look.flag, 'uz');
    assert.equal(look.text, 'TOSHKENT');
    assert.notEqual(look.accent, look.body);
    assert.ok(COLORS.some(([, c]) => c === look.body));
  }
});
test('flags have their own names, and names fit on a rocket', () => {
  assert.equal(new Set(FLAGS.map((f) => f.id)).size, FLAGS.length);
  assert.equal(new Set(FLAGS.map((f) => f.name)).size, FLAGS.length);
  assert.equal(flagOf('uz')!.ratio, 2);
  assert.equal(flagOf('us')!.ratio, 1.9);
});
test('every flag has its picture', () => {
  assert.ok(FLAGS.length >= 249);
  for (const f of FLAGS) assert.ok(existsSync(`public/assets/flags/${f.id}.webp`), f.name);
});
test('no short word is longer than fits', () => {
  for (const f of FLAGS) assert.ok(!f.short || f.short.length <= TEXT_MAX, f.name);
});
