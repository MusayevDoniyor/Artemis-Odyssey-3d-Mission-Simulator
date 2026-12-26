import assert from 'node:assert/strict';
import test from 'node:test';
import { isPhone } from '../src/phone/isPhone';

test('phones are told apart from everything else', () => {
  assert.equal(isPhone(true, 390, 844), true);
  assert.equal(isPhone(true, 932, 430), true, 'on its side');
  assert.equal(isPhone(true, 768, 1024), false, 'tablet');
  assert.equal(isPhone(false, 1280, 720), false, 'computer');
  assert.equal(isPhone(false, 1366, 560), false, 'computer with a low screen');
});
