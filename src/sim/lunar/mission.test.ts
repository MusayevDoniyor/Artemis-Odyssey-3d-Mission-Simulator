import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { RULES } from '../common/rules';
import { MOON } from '../artemis2/constants';
import { flatGround, tiledGround } from './ground';
import { ASCENT_DV, Body, deltaV, DOCKED_PROP, fly, LANDER, len, RETURN_PROP, TOUCHDOWN, TRANSFER_DV, type LanderState } from './lander';
import { MoonMission, NO_INPUT, WINDOW, type Assist, type MoonInput, type Site, type Step } from './mission';
import { decodeTile, type SiteFile } from './tiles';

const dir = new URL('../../../public/assets/moon/', import.meta.url);
const file = JSON.parse(readFileSync(new URL('mouton.json', dir), 'utf8')) as SiteFile;
const tiles = file.levels.map((l) => decodeTile(inflateSync(readFileSync(new URL(l.file, dir))), file.size, l));
const site: Site = { ground: tiledGround(tiles), elevation: file.elevation, aim: [file.aim[0], file.aim[1]], earth: file.earth! };
const flat: Site = { ...site, ground: flatGround, aim: [0, 0] };

/** Runs until a step is reached, or the mission ends, or the time limit passes. */
function runTo(m: MoonMission, step: Step, pilot: (m: MoonMission) => MoonInput = () => NO_INPUT, limit = 900): void {
  for (let t = 0; t < limit && m.step !== step && !m.result; t += 0.05) m.advance(0.05, pilot(m));
}
function toApproach(assist: Assist, where: Site = site, rules = RULES.normal): MoonMission {
  const m = new MoonMission(assist, where, rules);
  m.action();
  m.advance(3);
  m.action();
  if (assist === 'engineer') {
    while (m.toIgnition > 0) m.advance(0.1);
    m.action();
  }
  runTo(m, 'approach');
  assert.equal(m.step, 'approach');
  return m;
}
/** Finishes the current goal the way the Cadet's autopilot does. */
function work(m: MoonMission): void {
  const goal = m.goal!;
  const out = m.surface!;
  for (let t = 0; t < 700 && m.goal === goal; t += 0.05) {
    if (out.alert) out.decide(0);
    else if (!['walk', 'drive', 'aim'].includes(out.intent.kind) && !out.busy) m.action();
    const [walk, z] = out.lead(0.05);
    m.advance(0.05, { ...NO_INPUT, walk, z });
  }
  const [x, z] = out.here;
  assert.ok(goal.done, `${goal.id} was not finished: ${out.goalDistance.toFixed()} m left at ${x.toFixed()},${z.toFixed()}, ${JSON.stringify(out.rover)}`);
}

test('an unpowered lander keeps its orbital energy', () => {
  const body = new Body(flatGround, 0);
  const s: LanderState = { t: 0, p: [0, 100_000, 0], v: [Math.sqrt(MOON.mu / (body.radius + 100_000)), 0, 0], axis: [0, 1, 0], prop: 1000, throttle: 0 };
  const energy = () => len(s.v) ** 2 / 2 - MOON.mu / (body.altitude(s.p) + body.radius);
  const start = energy();
  for (let i = 0; i < 70_000; i++) fly(s, body, 0.1);
  assert.ok(Math.abs(energy() / start - 1) < 1e-6);
  assert.ok(Math.abs(body.altitude(s.p) - 100_000) < 50);
});

test('the engine gives the change in speed the rocket equation promises', () => {
  const body = new Body(flatGround, 0);
  const s: LanderState = { t: 0, p: [0, 1e12, 0], v: [0, 0, 0], axis: [1, 0, 0], prop: LANDER.prop, throttle: 1 };
  const promise = deltaV(s);
  while (s.throttle > 0) fly(s, body, 0.02);
  assert.ok(Math.abs(s.v[0] / promise - 1) < 0.002);
});

test('minimum thrust is below the weight at touchdown, so the craft can come down', () => {
  const g = MOON.mu / (MOON.radius + file.elevation) ** 2;
  assert.ok(LANDER.minThrottle * LANDER.thrust < (LANDER.dry + RETURN_PROP) * g);
});

test('the transfer to low orbit is paid for in propellant', () => {
  const m = new MoonMission('cadet', site);
  const before = deltaV(m.craft);
  assert.equal(m.craft.prop, DOCKED_PROP);
  m.action();
  m.advance(3);
  m.action();
  assert.ok(Math.abs(before - deltaV(m.craft) - TRANSFER_DV) < 1);
});

test('the site is level and sunlit, and the first aim point is not', () => {
  const m = new MoonMission('cadet', site);
  assert.ok(m.slopeAt(0, 0) < 5);
  assert.ok(site.ground.light!(0, 0) > 0.95);
  assert.ok(m.slopeAt(...site.aim) > TOUCHDOWN.slope);
});

test('a cadet can fly the whole mission with one key and walking', () => {
  const m = toApproach('cadet');
  assert.ok(m.action());
  assert.ok(m.slopeAt(...m.target) < 6);
  runTo(m, 'surface');
  assert.equal(m.step, 'surface');
  assert.ok(m.touchdown!.vertical < 1.6 && m.touchdown!.horizontal < 0.5, JSON.stringify(m.touchdown));
  assert.ok(m.hoverTime > 60, `hover time left ${m.hoverTime}`);
  while (m.step === 'surface') work(m);
  assert.ok(m.surface!.walker.walked < 500, `walked ${m.surface!.walker.walked}`);
  assert.ok(m.surface!.core > 0.95 && m.surface!.choice === 0);
  assert.equal(m.step, 'liftoff');
  m.action();
  runTo(m, 'docking');
  assert.equal(m.step, 'docking');
  runTo(m, 'done');
  assert.ok(m.result!.success && m.result!.score > 80, JSON.stringify(m.result));
});

test('wherever the crew lands, the rover reaches every place, ice in shadow and Earth in view', () => {
  for (const [x, z] of [[-300, -200], [0, 0], [120, -260], [200, 300]]) {
    const m = toApproach('cadet');
    m.target = [x, z];
    m.target = m.findFlat()!;
    const home = m.target;
    m.craft.p = [home[0], site.ground.height(...home) + 20, home[1]];
    m.craft.v = [0, -1, 0];
    runTo(m, 'surface');
    const out = m.surface!;
    const at = (id: string) => out.goals.find((g) => g.id === id)!;
    assert.ok(site.ground.light!(at('core').x, at('core').z) < 0.1, `${x},${z}: ice lies in sunlight`);
    assert.ok(out.seesEarth(at('earth').x, at('earth').z), `${x},${z}: Earth is hidden`);
    while (m.step === 'surface') work(m);
    assert.ok(out.rover.odometer < 4000, `${x},${z}: drove ${out.rover.odometer} m`);
  }
});

test('a race near the landing site has gates a driver can pass, and full power is quicker', () => {
  const lap = (boost: boolean) => {
    const m = toApproach('cadet');
    const home = m.findFlat()!;
    m.craft.p = [home[0], site.ground.height(...home) + 20, home[1]];
    m.craft.v = [0, -1, 0];
    m.target = home;
    runTo(m, 'surface');
    const s = m.surface!;
    s.riding = true;
    assert.ok(s.startRace());
    const race = s.race!;
    assert.ok(race.gates.length >= 6, `${race.gates.length} gates`);
    for (let t = 0; t < 900 && !race.done; t += 0.02) {
      const r = s.rover;
      if (r.tipped) s.act();
      const [x, z] = race.gates[race.next];
      const off = Math.atan2(Math.sin(Math.atan2(z - r.z, x - r.x) - r.yaw), Math.cos(Math.atan2(z - r.z, x - r.x) - r.yaw));
      s.boost = boost && Math.abs(off) < 0.15 && Math.hypot(x - r.x, z - r.z) > 25;
      const fast = r.v > (Math.abs(off) > 0.5 ? 1.5 : 9);
      s.step(0.02, fast ? -1 : 1, Math.max(-1, Math.min(1, off * 2.5)));
    }
    assert.ok(race.done, `stuck at gate ${race.next + 1}`);
    return race.time;
  };
  const [slow, quick] = [lap(false), lap(true)];
  assert.ok(quick < slow && slow < 500, `${slow} ${quick}`);
});

test('a cadet who touches nothing comes down on the crater wall and tips over', () => {
  const m = toApproach('cadet');
  runTo(m, 'done');
  assert.equal(m.result!.cause, 'tipped');
});

test('the ring moves the way it is pushed and the craft follows', () => {
  for (const push of [1, -1]) {
    const m = toApproach('cadet', flat);
    m.advance(2, { ...NO_INPUT, z: push });
    assert.ok(m.target[1] * push > 20);
    runTo(m, 'surface');
    assert.ok(Math.abs(m.landed![1] - m.target[1]) < 3);
  }
});

for (const level of ['normal', 'hard'] as const) test(`${level}: an engineer lands by hand`, () => {
  const m = toApproach('engineer', flat, RULES[level]);
  const pilot = (): MoonInput => {
    const sink = -Math.max(1.2, Math.min(9, m.clearance * 0.08));
    return { ...NO_INPUT, x: Math.max(-1, Math.min(1, -m.ring![0] / 60)), z: 0, rise: Math.max(-1, Math.min(1, (sink - m.rate) * 2)) };
  };
  runTo(m, 'surface', pilot);
  assert.equal(m.step, 'surface', JSON.stringify(m.touchdown));
});

test('letting go of the keys stops the drift', () => {
  const m = toApproach('engineer', flat);
  const hover = (seconds: number, z = 0) => {
    for (let t = 0; t < seconds; t += 0.05) m.advance(0.05, { ...NO_INPUT, z, rise: m.rate < 0 ? 1 : 0 });
  };
  hover(35);
  assert.ok(Math.hypot(m.craft.v[0], m.craft.v[2]) < 0.3, `still drifting at ${m.craft.v}`);
  hover(4, 1);
  assert.ok(m.craft.v[2] > 2, `right key moves right: ${m.craft.v[2]}`);
});

test('a cadet who takes over and presses nothing still lands softly', () => {
  const m = toApproach('cadet', flat);
  m.swapPilot();
  assert.equal(m.pilot, 'hand');
  runTo(m, 'surface');
  assert.equal(m.step, 'surface', JSON.stringify(m.touchdown));
});

test('the computer takes a hand-flown landing back', () => {
  const m = toApproach('engineer');
  for (let t = 0; t < 8; t += 0.05) m.advance(0.05, { ...NO_INPUT, x: 1, z: -1 });
  m.swapPilot();
  runTo(m, 'surface');
  assert.equal(m.step, 'surface', JSON.stringify(m.touchdown));
});

test('an engineer who does nothing hits the ground', () => {
  const m = toApproach('engineer');
  runTo(m, 'done');
  assert.equal(m.result!.cause, 'crash');
});

test('an engineer who never fires misses the landing', () => {
  const m = new MoonMission('engineer', site);
  m.action();
  m.advance(3);
  m.action();
  assert.equal(m.action(), false, 'too early');
  runTo(m, 'done');
  assert.equal(m.result!.cause, 'missed');
});

test('ignition anywhere in the window still reaches the gate', () => {
  for (const at of [WINDOW.ideal + 14_000, WINDOW.late + 1000]) {
    const m = new MoonMission('engineer', site);
    m.action();
    m.advance(3);
    m.action();
    while (m.range > at) m.advance(0.1);
    if (m.step === 'ignition') m.action();
    runTo(m, 'approach');
    assert.ok(Math.abs(m.range - 650) < 30 && m.speed < 35, `${at}: range ${m.range}, speed ${m.speed}`);
  }
});

test('hovering too long strands the crew, and longer still empties the tanks', () => {
  const m = toApproach('cadet', flat);
  m.craft.prop = RETURN_PROP - 200;
  runTo(m, 'done');
  assert.equal(m.result!.cause, 'stranded');
  const n = toApproach('cadet', flat);
  n.craft.prop = 100;
  runTo(n, 'done');
  assert.equal(n.result!.cause, 'empty');
});

test('the ascent costs what the return budget allows', () => {
  const m = toApproach('cadet', flat);
  runTo(m, 'surface');
  while (m.step === 'surface') work(m);
  m.craft.prop = RETURN_PROP;
  m.action();
  runTo(m, 'docking');
  assert.equal(m.step, 'docking');
  const spare = deltaV(m.craft);
  assert.ok(spare > 0 && spare < 0.08 * (ASCENT_DV + TRANSFER_DV), `${spare} m/s left`);
});

test('a jump on the Moon is about six times as high as on Earth', () => {
  const m = toApproach('cadet', flat);
  runTo(m, 'surface');
  m.surface!.hop();
  let top = 0;
  for (let i = 0; i < 200; i++) {
    m.advance(0.02);
    top = Math.max(top, m.surface!.walker.hop);
  }
  assert.ok(Math.abs(top - 0.79) < 0.04, `${top}`);
  assert.equal(m.surface!.walker.hop, 0);
});

test('a mission restored from a checkpoint continues the same way', () => {
  const a = toApproach('cadet');
  a.action();
  const b = MoonMission.restore(JSON.parse(JSON.stringify(a.snapshot())), site);
  runTo(a, 'surface');
  runTo(b, 'surface');
  assert.deepEqual(b.landed, a.landed);
  const c = MoonMission.restore(JSON.parse(JSON.stringify(a.snapshot())), site);
  while (c.step === 'surface') work(c);
  assert.equal(c.step, 'liftoff');
});
