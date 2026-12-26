import assert from 'node:assert/strict';
import test from 'node:test';
import { FLAGS, flagOf } from '../src/hangar/flags';
import { builtLivery, COLORS, randomLivery, readLivery, TEXT_MAX } from '../src/hangar/livery';

test('without a stored look a rocket keeps its own', () => {
  assert.deepEqual(readLivery('sls', undefined), builtLivery('sls'));
  assert.equal(readLivery('sls', null).text, 'USA');
  assert.equal(readLivery('own', 'broken').text, '');
});
test('a stored look comes back, and empty text stays empty', () => {
  const look = { ...builtLivery('sls'), flag: 'uz', text: 'UZBEKISTAN', small: '', body: 0xffffff, pattern: 'rings' as const };
  assert.deepEqual(readLivery('sls', JSON.parse(JSON.stringify(look))), look);
  assert.equal(readLivery('sls', { text: '', flag: '' }).text, '');
  assert.equal(readLivery('sls', { text: '', flag: '' }).flag, '');
});
test('damaged values fall back one by one', () => {
  const look = readLivery('sls', { flag: 'nowhere', body: 1e9, upper: 'red', emblem: 'cat', text: 'X'.repeat(99), finish: 'gloss' });
  assert.equal(look.flag, 'us');
  assert.equal(look.body, -1);
  assert.equal(look.upper, -1);
  assert.equal(look.emblem, 'none');
  assert.equal(look.text.length, TEXT_MAX);
  assert.equal(look.finish, 'gloss');
});
test('a random look keeps words and flag and never hides its pattern', () => {
  const mine = { ...builtLivery('own'), flag: 'uz', text: 'TOSHKENT' };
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
  assert.equal(flagOf('uz')!.w / flagOf('uz')!.h, 2);
  assert.equal(flagOf('us')!.w / flagOf('us')!.h, 1.9);
});
