import assert from 'node:assert/strict';
import test from 'node:test';
import { RULES } from '../common/rules';
import { Docking, HOLD, N, STILL, TO_STATION, type DockStep } from './docking';

function runTo(m: Docking, step: DockStep, limit = 1500): void {
  for (let t = 0; t < limit && m.step !== step && !m.result; t += 0.1) m.advance(0.1);
}
test('one lap of the orbit takes about 92 minutes', () => {
  assert.ok(Math.abs((2 * Math.PI) / N / 60 - 92.5) < 1);
});
test('Cadet docks and leaves with nothing but the main button', () => {
  const m = new Docking('cadet');
  m.action();
  runTo(m, 'hold');
  assert.equal(m.step, 'hold');
  assert.ok(Math.abs(m.gap - HOLD) < 2);
  m.action();
  runTo(m, 'docked');
  assert.equal(m.step, 'docked');
  assert.equal(m.bounces, 0);
  assert.ok(m.time < 420, `${m.time} s`);
  m.action();
  m.action();
  runTo(m, 'done');
  assert.ok(m.result!.success && m.result!.score >= 90, JSON.stringify(m.result));
});
test('a push toward the lander also makes Orion climb', () => {
  const m = new Docking('engineer');
  m.action();
  m.p = [-120, 0, 0];
  for (let t = 0; t < 20; t += 0.1) m.advance(0.1, { ...STILL, ahead: 1 });
  for (let t = 0; t < 60; t += 0.1) m.advance(0.1);
  assert.ok(m.v[0] > 0.6 && m.p[1] > 2, `${m.v[0]} m/s, ${m.p[1]} m`);
});
test('keys push the way they say: ahead, right and up', () => {
  for (const [key, axis] of [['ahead', 0], ['up', 1], ['right', 2]] as const) {
    const m = new Docking('engineer');
    m.action();
    const before = m.p[axis];
    for (let t = 0; t < 5; t += 0.1) m.advance(0.1, { ...STILL, [key]: 1 });
    assert.ok(m.p[axis] > before + 0.2, key);
  }
});
test('ramming breaks the ship, a fast or crooked touch bounces off', () => {
  const ram = new Docking('engineer');
  ram.action();
  Object.assign(ram, { p: [-1, 0, 0], v: [0.8, 0, 0] });
  runTo(ram, 'done', 20);
  assert.equal(ram.result!.success, false);
  const crooked = new Docking('engineer');
  crooked.action();
  Object.assign(crooked, { p: [-0.2, 0.4, 0], v: [0.1, 0, 0] });
  for (let t = 0; t < 5; t += 0.1) crooked.advance(0.1);
  assert.equal(crooked.bounces, 1);
  assert.ok(crooked.v[0] < 0);
});
for (const level of ['normal', 'hard'] as const) test(`${level}: Engineer can dock by tapping keys, on or off, with a human delay`, () => {
  const m = new Docking('engineer', undefined, RULES[level]);
  m.action();
  const key = (want: number, have: number) => (Math.abs(want - have) < 0.01 ? 0 : Math.sign(want - have));
  for (let t = 0; t < 900 && m.step !== 'docked' && !m.result; t += 0.3) {
    const input = {
      ahead: key(m.gap < 3 && m.offset > 0.1 ? 0 : Math.min(m.limit * 0.8, Math.max(0.09, m.gap * 0.018)), m.v[0]),
      up: key(Math.max(-0.3, Math.min(0.3, -m.p[1] * 0.12)), m.v[1]),
      right: key(Math.max(-0.3, Math.min(0.3, -m.p[2] * 0.12)), m.v[2]),
    };
    m.advance(0.3, input);
  }
  assert.equal(m.step, 'docked');
});
test('in front of the station a push toward it makes the capsule sink', () => {
  const m = new Docking('engineer', TO_STATION);
  m.action();
  m.p = [-120, 0, 0];
  for (let t = 0; t < 20; t += 0.1) m.advance(0.1, { ...STILL, ahead: 1 });
  for (let t = 0; t < 60; t += 0.1) m.advance(0.1);
  assert.ok(m.v[0] > 0.6 && m.p[1] < -2, `${m.v[0]} m/s, ${m.p[1]} m`);
});
test('Cadet docks to the station and leaves with nothing but the main button', () => {
  const m = new Docking('cadet', TO_STATION);
  assert.equal(m.gap, 200);
  m.action();
  runTo(m, 'hold');
  m.action();
  runTo(m, 'docked');
  assert.equal(m.bounces, 0);
  assert.ok(m.time < 520, `${m.time} s`);
  m.action();
  m.action();
  runTo(m, 'done');
  assert.ok(m.result!.success && m.result!.score >= 90, JSON.stringify(m.result));
});
test('Engineer can reach the station by tapping keys with a human delay', () => {
  const m = new Docking('engineer', TO_STATION);
  m.action();
  const key = (want: number, have: number) => (Math.abs(want - have) < 0.02 ? 0 : Math.sign(want - have));
  let old = { p: [...m.p], v: [...m.v] };
  for (let t = 0; t < 900 && m.step !== 'latch' && !m.result; t += 0.3) {
    const { p, v } = old;
    old = { p: [...m.p], v: [...m.v] };
    const side = (i: number) => key(Math.max(-0.4, Math.min(0.4, -p[i] * 0.05)), v[i]);
    m.advance(0.3, { ahead: key(Math.max(0.09, Math.min(1, -p[0] * 0.02)), v[0]), up: side(1), right: side(2) });
  }
  assert.equal(m.step, 'latch', `${m.p} ${m.v} ${m.bounces}`);
});
