import test from 'node:test';
import assert from 'node:assert/strict';
import { ascentGuide, createAscent, cutoff, separateBoosters, stepAscent } from './ascent';
import { RULES } from '../common/rules';
import { EARTH, G0, MOON, ORION, SLS } from './constants';
import { createEntry, stepEntry, deployChute } from './entry';
import { coast, engineFor, fire, planDeltaV, predict, type FlightState } from './flight';
import { elements, moonPosition } from './gravity';
import { CORRIDOR, DOSE_LIMIT, Mission, type MissionInput } from './mission';
import { flyPilot } from './pilot';

const IDLE: MissionInput = { turn: 0, throttle: 0, burn: false };
const circular = (alt: number): FlightState => ({
  t: 0, x: EARTH.radius + alt, y: 0, vx: 0, vy: Math.sqrt(EARTH.mu / (EARTH.radius + alt)),
  icpsAttached: false, icpsProp: 0, esmProp: ORION.prop,
});

test('coasting: a 400 km orbit keeps its energy and takes about 92.4 minutes', () => {
  const s = circular(400_000);
  const before = elements(s.x, s.y, s.vx, s.vy);
  assert.ok(Math.abs(before.period / 60 - 92.4) < 0.3);
  coast(s, before.period * 20);
  const after = elements(s.x, s.y, s.vx, s.vy);
  assert.ok(Math.abs(after.energy / before.energy - 1) < 1e-5);
});

test('engines: Δv follows the rocket equation and an empty tank gives none', () => {
  const s = circular(400_000);
  const engine = engineFor(s, 500);
  const m0 = ORION.crewModule + ORION.serviceDry + ORION.prop;
  const dv = fire(s, engine, () => [0, 1], 60);
  const used = (engine.thrust / (engine.isp * G0)) * 60;
  assert.ok(Math.abs(dv - engine.isp * G0 * Math.log(m0 / (m0 - used))) < 1e-6);
  s.esmProp = 0;
  const energy = elements(s.x, s.y, s.vx, s.vy).energy;
  assert.equal(fire(s, engine, () => [0, 1], 60), 0);
  assert.ok(Math.abs(elements(s.x, s.y, s.vx, s.vy).energy / energy - 1) < 1e-5);
});

for (const level of ['normal', 'hard'] as const) test(`${level}: an engineer who follows the flight director reaches the insertion orbit within limits`, () => {
  const s = createAscent(SLS.maxQAlpha * RULES[level].hull);
  while (s.status === 'flying' && s.t < 700) {
    const g = ascentGuide(s);
    if (g.cue === 'separate') separateBoosters(s);
    if (g.cue === 'cutoff') cutoff(s);
    const unit = (v: number) => Math.max(-1, Math.min(1, v));
    stepAscent(s, { pitch: unit((g.pitch - s.pitch) * 2), throttle: unit((g.throttle - s.throttle) * 20) }, 0.02);
  }
  assert.equal(s.status, 'cutoff');
  assert.ok(s.t > 440 && s.t < 520, `cutoff at ${s.t}`);
  assert.ok(s.apogee > 2_000_000 && s.apogee < 2_400_000);
  assert.ok(s.maxQ > 25_000 && s.maxQ < 40_000);
  assert.ok(s.maxG < 4);
});

test('no input cannot fly the ascent', () => {
  const m = new Mission('cadet');
  m.launch();
  for (let i = 0; i < 60 * 1200 && m.phase === 'ascent'; i++) m.advance(1 / 60, IDLE);
  assert.equal(m.phase, 'done');
  assert.equal(m.result?.success, false);
  assert.ok(m.result?.cause);
});

test('bad ascent input fails with a named cause', () => {
  const tilted = createAscent();
  while (tilted.status === 'flying' && tilted.t < 700) stepAscent(tilted, { pitch: 1, throttle: 0 }, 0.02);
  assert.equal(tilted.loss, 'aero');
  const early = createAscent();
  for (let i = 0; i < 3000; i++) stepAscent(early, { pitch: 0, throttle: 0 }, 0.02);
  separateBoosters(early);
  assert.equal(early.loss, 'srbRecontact');
});

test('a competent crew flies pad to splashdown with the real controls', () => {
  const m = new Mission('cadet');
  flyPilot(m);
  assert.equal(m.result?.success, true, `cause ${m.result?.cause} at ${m.step}`);
  assert.ok(m.flyby && m.flyby.altitude > 1_000_000 && m.flyby.altitude < 12_000_000);
  const days = m.time / 86_400;
  assert.ok(days > 7 && days < 12, `${days} days`);
  assert.ok(m.dose < DOSE_LIMIT);
  assert.ok(m.entry && m.entry.maxG < 10);
  assert.ok(m.result!.score >= 70, `score ${m.result!.score}`);
});

test('TLI needs a few hundred m/s from high orbit and its prediction comes true', () => {
  const m = new Mission('cadet');
  flyPilot(m, { stopAt: (x) => x.step === 'tli' && x.plan !== null });
  const dv = planDeltaV(m.plan!);
  assert.ok(dv > 340 && dv < 440, `TLI ${dv}`);
  const p = predict(m.flight!, m.plan);
  assert.ok(p.moon && p.home);
  const s = { ...m.flight! };
  assert.ok(Math.abs(predict(s, m.plan).moon!.altitude - p.moon!.altitude) < 1);
});

test('skipping the storm shelter exceeds the dose limit; using it does not', () => {
  const open = new Mission('cadet');
  flyPilot(open, { shelter: false, stopAt: (m) => m.flyby !== null });
  assert.ok(open.dose > DOSE_LIMIT, `${open.dose}`);
  const safe = new Mission('cadet');
  flyPilot(safe, { stopAt: (m) => m.flyby !== null });
  assert.ok(safe.dose < 140, `${safe.dose}`);
});

test('burns are blocked while the crew is in the storm shelter', () => {
  const m = new Mission('cadet');
  flyPilot(m, { stopAt: (x) => x.sheltered });
  assert.ok(m.sheltered);
  m.setPlan({ t: m.flight!.t + 5, prograde: 10, radial: 0 });
  for (let i = 0; i < 600; i++) m.advance(1 / 60, { ...IDLE, burn: true });
  assert.equal(m.delivered, 0);
});

test('entry: steep breaks the g limit, shallow skips out, an attached module burns up', () => {
  const run = (deg: number, bank: number, clean = true) => {
    const e = createEntry(EARTH.entryInterface, 10_970, (deg * Math.PI) / 180);
    e.bank = bank;
    while (e.status === 'flying' && e.t < 3000) {
      if ((e.altitude < 7_600 && !e.drogue) || (e.altitude < 2_900 && !e.mains)) deployChute(e);
      stepEntry(e, 0, clean, 0.05);
    }
    return e;
  };
  assert.equal(run(-8, 75).loss, 'overG');
  assert.equal(run(-5, 60).loss, 'skipOut');
  assert.equal(run(-5.9, 75, false).loss, 'burnup');
  const good = run(-5.9, 75);
  assert.equal(good.status, 'down');
  assert.ok(good.speed > 5 && good.speed < 11);
  assert.ok(good.maxG > 4 && good.maxG < 9);
});

test('corridor aim matches the published -5.9° style entry angle', () => {
  const r = EARTH.radius + EARTH.entryInterface;
  const angle = Math.acos(Math.sqrt((EARTH.radius + CORRIDOR.aim) / r)) * (180 / Math.PI);
  assert.ok(Math.abs(angle - 5.9) < 0.15);
});

test('the Moon keeps its real distance and month', () => {
  const a = moonPosition(0);
  const b = moonPosition(27.321661 * 86_400);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1000);
  assert.ok(Math.abs(Math.hypot(a.x, a.y) - MOON.distance) < 1);
});
