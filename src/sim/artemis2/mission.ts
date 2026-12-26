import { createAscent, cutoff, separateBoosters, stepAscent, type AscentLoss, type AscentState } from './ascent';
import { clamp, DEG, EARTH, ICPS, INSERTION, MOON, ORION, SLS } from './constants';
import { RULES, type Rules } from '../common/rules';
import { createEntry, deployChute, predictRange, RECOVERY_RANGE, stepEntry, type EntryLoss, type EntryState } from './entry';
import {
  altitude, burnDuration, coast, deltaVLeft, engineFor, fire, flightMass, moonRange, planDeltaV, predict, propellant,
  solvePlan, steering, type BurnPlan, type FlightState, type Prediction,
} from './flight';
import { elements, timeToApsis } from './gravity';

export type Phase = 'pad' | 'ascent' | 'orbit' | 'entry' | 'done';
export type Assist = 'cadet' | 'engineer';
export type LossCause = AscentLoss | EntryLoss | 'moonImpact' | 'earlyEntry' | 'consumables' | 'lostInSpace' | 'moduleAttached';
export type Step =
  | 'liftoff' | 'boosters' | 'insertion' | 'raisePerigee' | 'raiseApogee' | 'dropStage' | 'tli' | 'outbound'
  | 'storm' | 'flyby' | 'return' | 'dropModule' | 'entry' | 'chutes';

export interface MissionInput {
  /** Pitch, attitude or bank, depending on phase. -1..1 */
  turn: number;
  throttle: number;
  /** Engine held on (orbit phase). */
  burn: boolean;
}

export interface LogEntry {
  t: number;
  text: string;
  tone: 'info' | 'good' | 'bad';
}

export interface Storm {
  start: number;
  shelterStarted: number | null;
}

export const STORM = { warning: 3600, duration: 12 * 3600, shelterSetup: 1800, openDose: 320, shelterFactor: 0.3 };
export const DOSE_LIMIT = 250;
/** Vacuum perigee band that gives a survivable entry angle, and its centre (about -5.9°). */
export const CORRIDOR = { low: 42_000, high: 64_000, aim: 53_000 };
export const inCorridor = (perigee: number) => perigee > CORRIDOR.low && perigee < CORRIDOR.high;
export const FLYBY = { low: 100_000, high: 15_000_000 };
const MAX_DAYS = 16;
const MODULE_DROP_ALTITUDE = 5_000_000;

export interface MissionResult {
  success: boolean;
  cause: LossCause | null;
  score: number;
  rows: Array<{ label: string; value: string; points: number; max: number }>;
}

/** Own data of a Mission, without its methods. */
export type MissionSnapshot = { phase: Phase; assist: Assist } & Record<string, unknown>;

export class Mission {
  phase: Phase = 'pad';
  assist: Assist;
  ascent: AscentState;
  flight: FlightState | null = null;
  entry: EntryState | null = null;
  /** Spacecraft attitude in the orbit plane, rad. */
  heading = 0;
  holdAttitude = true;
  plan: BurnPlan | null = null;
  delivered = 0;
  burning = false;
  prediction: Prediction | null = null;
  moduleAttached = true;
  flyby: { altitude: number; t: number } | null = null;
  storm: Storm | null = null;
  dose = 3;
  warp = 1;
  warpTarget: number | null = null;
  houstonCalls = 0;
  log: LogEntry[] = [];
  track: number[] = [];
  ascentTrace: Array<{ t: number; alt: number; q: number; g: number }> = [];
  insertion: { apogee: number; perigee: number } | null = null;
  result: MissionResult | null = null;
  private acc = 0;
  private predictAge = 0;
  private closest = 1e12;
  private wentFar = false;
  /** The step a burn belongs to; it stays current until the engine stops. */
  private burnFor: Step | null = null;

  constructor(assist: Assist = 'cadet', public rules: Rules = RULES.normal) {
    this.assist = assist;
    this.ascent = createAscent((assist === 'cadet' ? SLS.cadetQAlpha : SLS.maxQAlpha) * rules.hull);
    this.holdAttitude = assist === 'cadet';
  }

  get time(): number {
    if (this.entry && this.flight) return this.flight.t + this.entry.t;
    return this.flight ? this.flight.t : this.ascent.t;
  }

  private note(text: string, tone: LogEntry['tone'] = 'info') {
    this.log.push({ t: this.time, text, tone });
  }

  /** What the crew should be working on now. */
  get step(): Step {
    if (this.phase === 'pad') return 'liftoff';
    if (this.burning && this.burnFor) return this.burnFor;
    if (this.phase === 'ascent') return this.ascent.srbAttached ? (this.ascent.t > 118 ? 'boosters' : 'liftoff') : 'insertion';
    const f = this.flight;
    if (this.phase === 'orbit' && f) {
      const el = elements(f.x, f.y, f.vx, f.vy);
      if (f.icpsAttached) {
        if (el.apogee >= 55_000_000) return 'dropStage';
        return el.perigee < 150_000 ? 'raisePerigee' : 'raiseApogee';
      }
      if (!this.moduleAttached) return 'entry';
      if (this.canDropModule) return 'dropModule';
      if (this.stormActive) return 'storm';
      if (this.flyby) return 'return';
      if (moonRange(f, f.t) < 66_000_000) return 'flyby';
      return el.apogee > 250_000_000 ? 'outbound' : 'tli';
    }
    return this.entry && this.entry.altitude < 15_000 ? 'chutes' : 'entry';
  }

  get canDropModule(): boolean {
    const f = this.flight;
    if (!f || this.phase !== 'orbit' || f.icpsAttached || !this.moduleAttached) return false;
    const falling = f.x * f.vx + f.y * f.vy < 0;
    return falling && altitude(f) < MODULE_DROP_ALTITUDE && elements(f.x, f.y, f.vx, f.vy).perigee < EARTH.entryInterface;
  }

  get stormActive(): boolean {
    return !!this.storm && this.time < this.storm.start + STORM.duration;
  }
  get sheltered(): boolean {
    const s = this.storm;
    return !!s && s.shelterStarted !== null && this.stormActive && this.time >= s.shelterStarted + STORM.shelterSetup;
  }
  get timeToIgnition(): number | null {
    if (!this.plan || !this.flight) return null;
    return this.plan.t - burnDuration(this.flight, planDeltaV(this.plan) - this.delivered) / 2 - this.flight.t;
  }
  get remainingDeltaV(): number {
    return this.plan ? planDeltaV(this.plan) - this.delivered : 0;
  }

  /** Plain copy of the whole state, for checkpoints and saved games. The difficulty is not part of it: a retry uses the one chosen now. */
  snapshot(): MissionSnapshot {
    return structuredClone({ ...this, prediction: null, rules: null }) as unknown as MissionSnapshot;
  }
  static restore(snapshot: MissionSnapshot, rules: Rules = RULES.normal): Mission {
    const m = Object.assign(new Mission(), structuredClone(snapshot), { rules });
    m.refresh();
    return m;
  }

  launch() {
    if (this.phase !== 'pad') return;
    this.phase = 'ascent';
    this.warp = 1;
    this.note('Liftoff from pad 39B', 'good');
  }

  /** The single context action: separate, cut off, deploy. Returns true when something happened. */
  action(): boolean {
    if (this.phase === 'ascent') {
      if (this.ascent.srbAttached) {
        const done = separateBoosters(this.ascent);
        if (done && this.ascent.status === 'flying') {
          this.note('Boosters away');
          this.warp = 4;
        }
        return done;
      }
      cutoff(this.ascent);
      return true;
    }
    const f = this.flight;
    if (this.phase === 'orbit' && f) {
      if (f.icpsAttached && this.step === 'dropStage') {
        f.icpsAttached = false;
        this.clearPlan();
        this.note('Upper stage released. Orion is on its own engine');
        return true;
      }
      if (this.canDropModule) {
        this.moduleAttached = false;
        this.clearPlan();
        this.note('Service module away. Heat shield exposed');
        return true;
      }
      return false;
    }
    if (this.phase === 'entry' && this.entry) {
      const first = this.entry.drogue === 0;
      const done = deployChute(this.entry, this.rules.chutes);
      if (done && this.entry.status === 'flying') {
        this.note(first ? 'Drogue parachutes open' : 'Main parachutes open', 'good');
        this.warp = first ? 4 : 12;
      }
      return done;
    }
    return false;
  }

  takeShelter() {
    if (!this.storm || !this.stormActive || this.storm.shelterStarted !== null) return;
    this.storm.shelterStarted = this.time;
    this.note('Crew building the storm shelter');
  }

  setPlan(plan: BurnPlan | null) {
    if (this.burning || this.phase !== 'orbit' || !this.moduleAttached) return;
    this.plan = plan;
    this.delivered = 0;
    this.warpTarget = null;
    this.warp = 1;
    this.refresh();
  }
  private clearPlan() {
    this.plan = null;
    this.delivered = 0;
    this.burning = false;
    this.refresh();
  }

  setWarp(w: number) {
    this.warp = w;
    this.warpTarget = null;
  }

  /** Next moment worth stopping at. */
  /** Seconds left before ignition when a time jump ends. Engineers need time to point the craft. */
  private get lead(): number {
    return this.assist === 'cadet' ? 6 : 20;
  }
  nextEvent(): { t: number; label: string } | null {
    const f = this.flight;
    if (this.phase !== 'orbit' || !f) return null;
    const ignition = this.timeToIgnition;
    if (ignition !== null) return ignition > this.lead + 5 ? { t: f.t + ignition - this.lead, label: 'ignition' } : null;
    if (this.stormActive && this.storm) return { t: this.storm.start + STORM.duration + 5, label: 'storm end' };
    const p = this.prediction;
    if (p?.moon && !this.flyby) return p.moon.t > f.t + 60 ? { t: p.moon.t + 900, label: 'the Moon' } : null;
    const el = elements(f.x, f.y, f.vx, f.vy);
    if (p?.home && p.end === 'home' && (inCorridor(p.home.perigee) || p.home.t - f.t < 86_400)) {
      return p.home.t - f.t > 25 ? { t: p.home.t - 20, label: 'entry' } : null;
    }
    if (this.flyby || el.apogee > 250_000_000) return { t: f.t + 86_400, label: 'next day' };
    const up = f.x * f.vx + f.y * f.vy > 0;
    return up
      ? { t: f.t + timeToApsis(f, 'apogee'), label: 'apogee' }
      : { t: f.t + timeToApsis(f, 'perigee'), label: 'perigee' };
  }
  warpToNext() {
    const e = this.nextEvent();
    if (e) this.warpTarget = e.t;
  }

  private refresh() {
    if (this.flight && this.phase === 'orbit') this.prediction = predict(this.flight, null);
    this.predictAge = 0;
  }

  /** Advances by `dt` wall-clock seconds. */
  advance(dt: number, input: MissionInput) {
    if (this.phase === 'ascent') this.stepAscentPhase(dt, input);
    else if (this.phase === 'orbit') this.stepOrbit(dt, input);
    else if (this.phase === 'entry') this.stepEntryPhase(dt, input);
  }

  private stepAscentPhase(dt: number, input: MissionInput) {
    const a = this.ascent;
    const h = 0.02;
    const before = a.t;
    // Cutoff is a matter of seconds, so the clock returns to real time for it.
    if (!a.srbAttached && a.apogee > INSERTION.apogee * 0.15) this.warp = 1;
    this.acc += dt * this.warp;
    while (this.acc >= h && a.status === 'flying') {
      this.acc -= h;
      // Stick rates are per wall-clock second, so steering feels the same at any time rate.
      stepAscent(a, { pitch: input.turn / Math.sqrt(this.warp), throttle: input.throttle * 2 }, h, 5 * this.rules.hull);
      if (this.ascentTrace.length === 0 || a.t - this.ascentTrace[this.ascentTrace.length - 1].t > 2) {
        this.ascentTrace.push({ t: a.t, alt: a.r - EARTH.radius, q: a.q, g: a.g });
      }
    }
    // Default time rates; the player can change them at any point.
    if (before < 15 && a.t >= 15) this.warp = 2;
    if (a.srbAttached && before < 118 && a.t >= 118) this.warp = 1;
    if (a.status === 'lost') this.finish(a.loss);
    else if (a.status === 'cutoff') {
      const c = Math.cos(a.theta);
      const n = Math.sin(a.theta);
      this.flight = {
        t: a.t, x: a.r * c, y: a.r * n, vx: a.vr * c - a.vt * n, vy: a.vr * n + a.vt * c,
        icpsAttached: true, icpsProp: ICPS.prop, esmProp: ORION.prop,
      };
      this.heading = Math.atan2(this.flight.vy, this.flight.vx);
      this.insertion = { apogee: a.apogee, perigee: a.perigee };
      this.phase = 'orbit';
      this.warp = 1;
      this.note(`Engine cutoff. Orbit ${Math.round(a.perigee / 1000)} × ${Math.round(a.apogee / 1000)} km`, 'good');
      this.refresh();
    }
  }

  private stepOrbit(dt: number, input: MissionInput) {
    const f = this.flight!;
    // Cadets get an ignition interlock; engineers may fire whenever they like.
    const armed = this.assist === 'engineer' || (this.timeToIgnition ?? Infinity) < 1;
    const wantsBurn = input.burn && !!this.plan && armed && !this.sheltered && this.moduleAttached;
    if (wantsBurn && !this.burning && propellant(f) > 0) {
      this.burnFor = this.step;
      this.burning = true;
      this.warpTarget = null;
    }
    this.steer(dt, input);
    if (this.burning && this.plan) {
      this.warp = 1;
      this.warpTarget = null;
      if (!input.burn || propellant(f) <= 0) this.endBurn();
      else this.burnStep(dt);
    } else {
      this.coastStep(dt);
    }
    if (this.phase !== 'orbit') return;
    this.predictAge += dt;
    if (this.predictAge > (this.burning ? 0.25 : 4)) this.refresh();
  }

  private steer(dt: number, input: MissionInput) {
    const f = this.flight!;
    if (input.turn !== 0) {
      this.holdAttitude = false;
      this.heading -= input.turn * 0.7 * dt;
    } else if (this.holdAttitude) {
      const goal = this.goalHeading(f);
      let d = goal - this.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      // At high time rates the craft has ample time to settle between frames.
      this.heading += this.warp > 10 || this.warpTarget !== null ? d : clamp(d, -0.8 * dt, 0.8 * dt);
    }
  }
  goalHeading(f: FlightState): number {
    const [x, y] = this.plan ? steering(f, this.plan) : steering(f, { t: 0, prograde: 1, radial: 0 });
    return Math.atan2(y, x);
  }
  get pointingError(): number {
    if (!this.flight) return 0;
    const d = this.goalHeading(this.flight) - this.heading;
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / DEG;
  }

  /** Long burns are shown time-compressed; the clock slows to real time as the target Δv nears. */
  get burnRate(): number {
    const f = this.flight;
    if (!f || !this.plan) return 1;
    const e = engineFor(f, planDeltaV(this.plan));
    const left = this.remainingDeltaV / (e.thrust / flightMass(f));
    return this.assist === 'cadet' ? clamp(left / 2, 1, 90) : clamp(left / 5, 1, 60);
  }

  private burnStep(dt: number) {
    const f = this.flight!;
    const plan = this.plan!;
    const engine = engineFor(f, planDeltaV(plan));
    const held = this.holdAttitude;
    const hx = Math.cos(this.heading);
    const hy = Math.sin(this.heading);
    const [gx, gy] = steering(f, plan);
    const simDt = dt * this.burnRate;
    const dv = fire(f, engine, held ? (p) => rotate(steering(p, plan), this.heading - this.goalHeading(f)) : () => [hx, hy], simDt);
    this.delivered += dv * (hx * gx + hy * gy);
    this.dose += (0.5 * simDt) / 86_400;
    this.trackPoint();
    this.watch();
  }

  private endBurn() {
    this.burning = false;
    const error = -this.remainingDeltaV;
    if (this.plan && this.delivered > 0.5 * planDeltaV(this.plan)) {
      this.note(
        `Burn complete: ${this.delivered.toFixed(1)} m/s, ${error >= 0 ? '+' : ''}${error.toFixed(1)} m/s off plan`,
        Math.abs(error) < Math.max(0.5, planDeltaV(this.plan) * 0.01) ? 'good' : 'info'
      );
      this.clearPlan();
    } else this.refresh();
  }

  private coastStep(dt: number) {
    const f = this.flight!;
    if (this.warpTarget !== null) {
      const left = this.warpTarget - f.t;
      this.warp = clamp(left / 0.5, 1, 40_000);
      if (left <= 1) {
        this.warpTarget = null;
        this.warp = 1;
      }
    }
    let simDt = dt * this.warp;
    const ignition = this.timeToIgnition;
    if (ignition !== null) {
      const stop = this.lead * 0.75;
      if (ignition > stop && simDt > ignition - stop) {
        simDt = ignition - stop;
        this.setWarp(1);
      }
      if (this.plan && f.t > this.plan.t + 900) {
        this.note('Burn window missed. Plan it again', 'bad');
        this.clearPlan();
      }
    }
    const storm = this.storm;
    if (storm && !this.sheltered && this.stormActive) this.warp = Math.min(this.warp, 600);
    const before = f.t;
    const hadStorm = !!storm;
    const couldDrop = this.canDropModule;
    let accrued = before;
    coast(f, simDt, (s) => {
      this.dose += this.doseRate(accrued) * (s.t - accrued);
      accrued = s.t;
      this.watch();
      return this.phase !== 'orbit' || (!hadStorm && !!this.storm) || (!couldDrop && this.canDropModule);
    });
    this.trackPoint();
    if (!hadStorm && this.storm) this.setWarp(1);
    if (!couldDrop && this.canDropModule) {
      this.setWarp(10);
      this.note('Entry in minutes. Release the service module');
    }
    if (this.phase === 'orbit' && f.t > MAX_DAYS * 86_400) this.finish('consumables');
  }

  /** mSv per second at time `t`. */
  private doseRate(t: number): number {
    let rate = 0.5 / 86_400;
    if (this.storm) {
      const u = (t - this.storm.start) / STORM.duration;
      if (u > 0 && u < 1) {
        const shape = u < 0.25 ? u / 0.25 : (1 - u) / 0.75;
        const covered = this.storm.shelterStarted !== null && t >= this.storm.shelterStarted + STORM.shelterSetup;
        rate += ((2 * STORM.openDose) / STORM.duration) * shape * (covered ? STORM.shelterFactor : 1);
      }
    }
    return rate;
  }

  private watch() {
    const f = this.flight!;
    const r = Math.hypot(f.x, f.y);
    const d = moonRange(f, f.t);
    if (!this.storm && !f.icpsAttached && r > 200_000_000) {
      this.storm = { start: f.t + STORM.warning, shelterStarted: null };
      this.note('Solar particle event detected. Radiation peaks in a few hours', 'bad');
    }
    if (r > 300_000_000) this.wentFar = true;
    if (d < 66_000_000) {
      if (d < this.closest) this.closest = d;
      else if (!this.flyby && d > this.closest + 20_000) {
        this.flyby = { altitude: this.closest - MOON.radius, t: f.t };
        this.note(`Closest approach: ${Math.round(this.flyby.altitude / 1000).toLocaleString('en-US')} km above the Moon`, 'good');
        this.setWarp(1);
      }
    }
    if (d < MOON.radius) this.finish('moonImpact');
    else if (r > 900_000_000) this.finish('lostInSpace');
    else if (r - EARTH.radius < EARTH.entryInterface && f.x * f.vx + f.y * f.vy < 0) this.beginEntry();
  }

  private beginEntry() {
    const f = this.flight!;
    if (f.icpsAttached || !this.wentFar) return this.finish('earlyEntry');
    const v = Math.hypot(f.vx, f.vy);
    const gamma = Math.asin((f.x * f.vx + f.y * f.vy) / (Math.hypot(f.x, f.y) * v));
    this.entry = createEntry(altitude(f), v, gamma);
    this.phase = 'entry';
    this.plan = null;
    this.warp = 4;
    this.note(`Entry interface at ${(gamma / DEG).toFixed(1)}°, ${(v / 1000).toFixed(2)} km/s`);
  }

  private stepEntryPhase(dt: number, input: MissionInput) {
    const e = this.entry!;
    this.acc += dt * this.warp;
    const h = 0.02;
    while (this.acc >= h && e.status === 'flying') {
      this.acc -= h;
      stepEntry(e, (input.turn * 3) / this.warp, !this.moduleAttached, h, this.rules.entryG);
    }
    this.predictAge += dt;
    if (this.predictAge > 0.2 && e.altitude > 10_000) {
      e.predictedRange = predictRange(e);
      this.predictAge = 0;
    }
    if (e.status === 'lost') this.finish(e.loss === 'burnup' && this.moduleAttached ? 'moduleAttached' : e.loss);
    else if (e.status === 'down') {
      this.note('Splashdown', 'good');
      this.finish(null);
    }
  }

  private trackPoint() {
    const f = this.flight!;
    const n = this.track.length;
    if (n && f.t - this.track[n - 1] < Math.max(60, 0.04 * Math.sqrt(Math.hypot(f.x, f.y) ** 3 / EARTH.mu))) return;
    this.track.push(f.x, f.y, f.t);
  }

  private finish(cause: LossCause | null) {
    if (this.phase === 'done') return;
    this.result = scoreMission(this, cause);
    this.phase = 'done';
    this.burning = false;
  }

  /** Default burn point for the current step, with no Δv yet. */
  draftPlan(): BurnPlan | null {
    const f = this.flight;
    if (!f || this.phase !== 'orbit') return null;
    const at = (which: 'perigee' | 'apogee') => {
      let wait = timeToApsis(f, which);
      if (wait < 200) wait += elements(f.x, f.y, f.vx, f.vy).period;
      return f.t + wait;
    };
    if (this.step === 'raisePerigee') return { t: at('apogee'), prograde: 0, radial: 0 };
    if (this.step === 'raiseApogee') return { t: at('perigee'), prograde: 0, radial: 0 };
    if (this.step === 'tli') return { t: at('perigee'), prograde: 0, radial: 0 };
    return { t: f.t + 1800, prograde: 0, radial: 0 };
  }

  /** Mission Control's solution for the current step, found with the same predictor the player sees. */
  askHouston(): BurnPlan | null {
    const f = this.flight;
    const draft = this.draftPlan();
    if (!f || !draft) return null;
    let plan: BurnPlan | null = null;
    if (this.step === 'raisePerigee') plan = solvePlan(f, { ...draft, prograde: 15 }, 'prograde', 185_000, (p) => p.perigee, 1);
    else if (this.step === 'raiseApogee') {
      plan = solvePlan(f, { ...draft, prograde: 2200 }, 'prograde', 70_000_000, (p) => p.apogee, 2, 200, 100_000);
    } else if (this.step === 'tli') plan = this.solveTli(f, draft);
    else plan = this.solveCorrection(f, draft);
    // Cadets fly plans made by Mission Control, as real crews do. Engineers pay for one.
    if (plan && this.assist === 'engineer') this.houstonCalls++;
    return plan;
  }

  private solveTli(f: FlightState, draft: BurnPlan): BurnPlan | null {
    let best: { cost: number; dv: number } | null = null;
    const v = elements(f.x, f.y, f.vx, f.vy);
    const rp = EARTH.radius + v.perigee;
    const base = Math.sqrt(EARTH.mu * (2 / rp - 2 / (rp + 400_000_000))) - Math.sqrt(EARTH.mu * (2 / rp - 1 / v.a));
    for (let dv = base - 30; dv < base + 45; dv += 1) {
      const p = predict(f, { ...draft, prograde: dv });
      if (!p.moon || p.moon.altitude < 1_500_000 || p.moon.altitude > 12_000_000) continue;
      const miss = p.home ? Math.abs(p.home.perigee - CORRIDOR.aim) : 30_000_000;
      const cost = miss + Math.abs(p.moon.altitude - 6_500_000) * 0.2;
      if (!best || cost < best.cost) best = { cost, dv };
    }
    return best ? { ...draft, prograde: best.dv } : null;
  }

  private solveCorrection(f: FlightState, draft: BurnPlan): BurnPlan | null {
    const home = (p: Prediction) => (p.home ? p.home.perigee : null);
    let best: { miss: number; dv: number } | null = null;
    for (let i = -40; i <= 40; i++) {
      const dv = Math.sign(i) * (i * i) / 10;
      const p = predict(f, { ...draft, radial: dv });
      if (!p.home || (p.moon && p.moon.altitude < 300_000)) continue;
      const miss = Math.abs(p.home.perigee - CORRIDOR.aim);
      if (!best || miss < best.miss) best = { miss, dv };
    }
    if (!best) return null;
    return solvePlan(f, { ...draft, radial: best.dv || 0.1 }, 'radial', CORRIDOR.aim, home, 0.05, 5, 1500);
  }

  get deltaVLeft(): number {
    return this.flight ? deltaVLeft(this.flight) : 0;
  }
}

function rotate([x, y]: [number, number], a: number): [number, number] {
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
}

function scoreMission(m: Mission, cause: LossCause | null): MissionResult {
  const rows: MissionResult['rows'] = [];
  const add = (label: string, value: string, max: number, quality: number) =>
    rows.push({ label, value, max, points: Math.round(max * clamp(quality, 0, 1)) });
  const n = (v: number) => Math.round(v).toLocaleString('en-US');
  if (m.insertion) {
    add('Orbit insertion', `${n(m.insertion.apogee / 1000)} km apogee`, 15,
      1.15 - Math.abs(m.insertion.apogee - INSERTION.apogee) / 1_500_000);
  }
  if (m.flyby) {
    const ok = m.flyby.altitude > FLYBY.low && m.flyby.altitude < FLYBY.high;
    add('Lunar flyby', `${n(m.flyby.altitude / 1000)} km`, 25, ok ? 1 : 0.4);
    add('Radiation', `${n(m.dose)} mSv`, 15, (DOSE_LIMIT - m.dose) / 120);
  }
  if (m.entry && m.flight) {
    const angle = m.entry.entryAngle / DEG;
    add('Entry angle', `${angle.toFixed(1)}°`, 15, 1.2 - Math.abs(angle + 5.9) / 0.6);
    if (!cause) {
      const miss = Math.abs(m.entry.range - RECOVERY_RANGE) / 1000;
      add('Peak load', `${m.entry.maxG.toFixed(1)} g`, 10, (10.5 - m.entry.maxG) / 3.5);
      add('Splashdown', `${n(miss)} km from the ship`, 10, 1.1 - miss / 600);
      add('Propellant left', `${n(deltaVLeft(m.flight))} m/s`, 10, deltaVLeft(m.flight) / 550);
    }
  }
  const raw = rows.reduce((s, r) => s + r.points, 0) - 2 * m.houstonCalls;
  return { success: !cause, cause, rows, score: clamp(raw, 0, 100) };
}
