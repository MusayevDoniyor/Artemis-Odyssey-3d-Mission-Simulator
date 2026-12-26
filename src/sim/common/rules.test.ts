import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { EARTH } from '../artemis2/constants';
import { createEntry, DROGUE_ALTITUDE, MAIN_ALTITUDE } from '../artemis2/entry';
import { CORRIDOR, Mission } from '../artemis2/mission';
import { entryInput, flyPilot } from '../artemis2/pilot';
import { Docking, TO_LANDER, TO_STATION } from '../dock/docking';
import { flatGround, tiledGround } from '../lunar/ground';
import { MoonMission, NO_INPUT, type Site } from '../lunar/mission';
import { touchdownLoss } from '../lunar/lander';
import { decodeTile, type SiteFile } from '../lunar/tiles';
import { Launch } from '../rocket/launch';
import { ROCKETS } from '../rocket/spec';
import { Expedition } from '../world/expedition';
import { Dive, GIANTS, type GiantId } from '../world/giants';
import { decodeGlobe, makeSite } from '../world/terrainMaker';
import { WORLDS, type WorldId } from '../world/worlds';
import { RULES, type Level } from './rules';

const LEVELS = Object.keys(RULES) as Level[];
const dir = new URL('../../../public/assets/moon/', import.meta.url);
const file = JSON.parse(readFileSync(new URL('mouton.json', dir), 'utf8')) as SiteFile;
const site: Site = {
  ground: tiledGround(file.levels.map((l) => decodeTile(inflateSync(readFileSync(new URL(l.file, dir))), file.size, l))),
  elevation: file.elevation, aim: [file.aim[0], file.aim[1]], earth: file.earth!,
};

test('each step up forgives less, in everything', () => {
  const { easy, normal, hard } = RULES;
  const falling = (pick: (r: typeof easy) => number) => assert.ok(pick(easy) > pick(normal) && pick(normal) > pick(hard));
  falling((r) => r.touchdown.vertical);
  falling((r) => r.touchdown.horizontal);
  falling((r) => r.touchdown.slope);
  falling((r) => r.touchdown.tilt);
  falling((r) => -r.burn);
  falling((r) => r.dock.fast - r.dock.slow);
  falling((r) => r.dock.offset);
  falling((r) => r.dock.crash);
  for (const key of ['hull', 'entryG', 'chutes', 'mach', 'probe'] as const) falling((r) => r[key]);
});
test('the same touchdown holds on one level and breaks the legs on the next', () => {
  const at = (vertical: number, level: Level) => touchdownLoss({ vertical, horizontal: 0, slope: 0, tilt: 0 }, RULES[level]);
  assert.deepEqual([at(4, 'easy'), at(4, 'normal')], [null, 'crash']);
  assert.deepEqual([at(2.5, 'normal'), at(2.5, 'hard')], [null, 'crash']);
});

for (const level of LEVELS) {
  const rules = RULES[level];
  test(`${level}: the main button alone still docks, at both ports`, () => {
    for (const port of [TO_LANDER, TO_STATION]) {
      const m = new Docking('cadet', port, rules);
      for (let t = 0; t < 2000 && !m.result; t += 0.1) {
        m.action();
        m.advance(0.1);
      }
      assert.ok(m.result?.success && m.bounces === 0, `${m.step}, ${m.bounces} bounces`);
    }
  });
  test(`${level}: the main button alone still lands on the Moon with enough fuel to go home`, () => {
    const m = new MoonMission('cadet', site, rules);
    for (let t = 0; t < 2000 && m.step !== 'surface' && !m.result; t += 0.05) {
      if (m.step !== 'approach') m.action();
      else if (m.slopeAt(...m.target) >= 6) m.action();
      m.advance(0.05, NO_INPUT);
    }
    assert.equal(m.step, 'surface', `${m.result?.cause} ${JSON.stringify(m.touchdown)}`);
    assert.ok(m.hoverTime > 30, `${m.hoverTime} s left`);
  });
  test(`${level}: the computer still lands Perseverance`, () => {
    const m = new Expedition('mars', 'cadet', { ground: flatGround, elevation: 0, world: 'mars' }, rules);
    m.action();
    for (let t = 0; t < 900 && m.step !== 'surface' && !m.result; t += 0.05) m.advance(0.05);
    assert.equal(m.step, 'surface', `${m.loss} ${m.hoverTime}`);
  });
  test(`${level}: the main button alone still measures all layers of every giant`, () => {
    for (const id of Object.keys(GIANTS) as GiantId[]) {
      const m = new Dive(id, rules);
      m.action();
      assert.ok(m.plan.ok, id);
      m.action();
      for (let i = 0; i < 20_000 && !m.result; i++) {
        if (m.step === 'chute' || m.step === 'shield' || (m.step === 'sink' && m.cutNow)) m.action();
        m.advance(0.2);
      }
      assert.ok(m.result?.success && m.tasted.every(Boolean), `${id} ${m.result?.loss}`);
    }
  });
}

// Easy is wider than normal, which the other tests cover, so only the strictest limits are flown to the end here.
test('hard: every rocket still reaches orbit on its autopilot', () => {
  for (const spec of ROCKETS) {
    const m = new Launch(spec, RULES.hard);
    m.action();
    for (let t = 0; t < 3000 && !m.result; t += 0.1) m.advance(0.1, { turn: 0, throttle: 0 });
    assert.equal(m.result?.success, true, `${spec.name}: ${m.result?.failure}`);
  }
});
test('hard: a competent crew still flies around the Moon and home', () => {
  const m = new Mission('cadet', RULES.hard);
  flyPilot(m);
  assert.equal(m.result?.success, true, `${m.result?.cause} at ${m.step}, ${m.entry?.maxG} g`);
});
test('hard: the computer still lands on every world', () => {
  const places: Record<WorldId, [number, number]> = { moon: [-43.3, -11.4], mars: [18.65, -133.8], mercury: [-60, 20], venus: [65, 3], ceres: [-10.5, -44], pluto: [-5, 160] };
  for (const id of Object.keys(WORLDS) as WorldId[]) {
    const map = decodeGlobe(inflateSync(readFileSync(new URL(`../../../public/assets/worlds/${id}.bin`, import.meta.url))), id);
    const { tiles, file: at } = makeSite(map, id, ...places[id]);
    const m = new Expedition('free', 'cadet', { ground: tiledGround(tiles), elevation: at.elevation, world: id }, RULES.hard);
    m.action();
    for (let t = 0; t < 900 && !m.landed && !m.result; t += 0.05) m.advance(0.05);
    assert.equal(m.loss, null, `${id}: ${m.loss} ${JSON.stringify(m.touchdown)}`);
    assert.ok(m.landed, id);
  }
});
test('a checkpoint is flown on under the rules chosen for the retry', () => {
  const m = new MoonMission('cadet', site);
  assert.equal(MoonMission.restore(m.snapshot(), site, RULES.easy).rules, RULES.easy);
  const saved = JSON.parse(JSON.stringify(new Mission('cadet', RULES.easy).snapshot()));
  assert.equal(Mission.restore(saved, RULES.hard).rules, RULES.hard);
});
test('hard: both edges of the return corridor on the screen are safe to fly', () => {
  const home = new Mission('cadet');
  flyPilot(home, { stopAt: (m) => m.phase === 'entry' });
  const v = home.entry!.entrySpeed;
  const top = EARTH.radius + EARTH.entryInterface;
  for (const perigee of [CORRIDOR.low, CORRIDOR.high]) {
    const m = Mission.restore(home.snapshot(), RULES.hard);
    const low = EARTH.radius + perigee;
    const fastest = Math.sqrt(v * v + 2 * EARTH.mu * (1 / low - 1 / top));
    m.entry = createEntry(EARTH.entryInterface, v, -Math.acos((low * fastest) / (top * v)));
    for (let i = 0; i < 300_000 && m.phase !== 'done'; i++) {
      const e = m.entry;
      if ((e.altitude < DROGUE_ALTITUDE && !e.drogue) || (e.altitude < MAIN_ALTITUDE && !e.mains)) m.action();
      m.advance(1 / 60, entryInput(m));
    }
    assert.equal(m.result?.success, true, `${perigee}: ${m.result?.cause}, ${m.entry.maxG} g`);
  }
});
test('easy: a contact outside the normal limits counts, but earns nothing for it', () => {
  const m = new Docking('engineer', TO_LANDER, RULES.easy);
  m.action();
  Object.assign(m, { p: [-0.05, 0.25, 0], v: [0.22, 0, 0] });
  for (let t = 0; t < 2000 && !m.result; t += 0.1) {
    if (m.step === 'docked' || m.step === 'inside') m.action();
    m.advance(0.1);
  }
  assert.ok(m.result?.success);
  assert.deepEqual(m.result!.rows.slice(0, 2).map((r) => r.points), [0, 0]);
});
