/** Any rocket from the pad to a 200 km orbit: staging, steering, and the ways it can fail. */
import { airDensity, clamp, DEG, EARTH, G0 } from '../artemis2/constants';
import { elements } from '../artemis2/gravity';
import { RULES, type Rules } from '../common/rules';
import { fade, massAbove, thrustToWeight, type RocketSpec } from './spec';

export type Failure = 'weak' | 'aero' | 'impact' | 'empty';
export const ORBIT = 200_000;
/** Lowest perigee that counts as an orbit, metres. */
const HELD = 150_000;
const MAX_G = 4;
/** Structural limit on air pressure times the angle to the wind, Pa·deg. */
const MAX_LOAD = 260_000;

export interface Controls {
  /** -1 toward vertical, +1 toward the horizon. */
  turn: number;
  throttle: number;
}

export class RocketFlight {
  t = 0;
  r = EARTH.radius;
  /** Downrange angle from the pad. */
  theta = 0;
  vr = 0;
  vt = EARTH.spinAtPad;
  /** Tilt from vertical in degrees. */
  pitch = 0;
  throttle = 1;
  /** Stage burning now. */
  stage = 0;
  prop: number[];
  strapProp: number;
  straps: boolean;
  covered: boolean;
  g = 1;
  maxG = 1;
  q = 0;
  maxQ = 0;
  load = 0;
  mach = 0;
  apogee = 0;
  perigee = -EARTH.radius;
  /** Seconds before the next stage lights. */
  coast = 0;
  result: { success: boolean; failure: Failure | null } | null = null;

  constructor(readonly spec: RocketSpec, readonly turn = TURN.usual, readonly rules: Rules = RULES.normal) {
    this.prop = spec.stages.map((s) => s.prop);
    this.straps = !!spec.straps;
    this.strapProp = spec.straps ? spec.straps.prop * spec.straps.count : 0;
    this.covered = spec.shed > 0;
    if (thrustToWeight(spec) < 1.02) this.result = { success: false, failure: 'weak' };
  }
  /** Load that breaks this rocket. */
  get maxLoad(): number {
    return MAX_LOAD * this.rules.hull;
  }
  get altitude(): number {
    return this.r - EARTH.radius;
  }
  /** Speed over the turning ground. */
  get wind(): number {
    return this.vt - EARTH.spinAtPad * (this.r / EARTH.radius);
  }
  get mass(): number {
    const s = this.spec;
    const used = s.stages[this.stage].prop - this.prop[this.stage];
    return massAbove(s, this.stage) - used - (this.covered ? 0 : s.shed) + (this.straps ? s.straps!.dry * s.straps!.count + this.strapProp : 0);
  }
  /** Solid boosters fade at the end. Those that share the core's engines ease off before the crew is squeezed too hard. */
  get strapThrottle(): number {
    const { straps: b, stages, saves } = this.spec;
    if (!b || !this.straps || this.strapProp === 0) return 0;
    if (b.fuel === 'solid') return fade(this.strapProp / (b.prop * b.count));
    return saves ? clamp((MAX_G * G0 * this.mass - this.throttle * stages[0].thrust) / (b.thrust * b.count), stages[0].low, 1) : 1;
  }
  /** What SPACE does now, when there is something to do. */
  get order(): 'boosters' | 'stage' | null {
    if (this.result) return null;
    if (this.straps && this.strapProp === 0) return 'boosters';
    return this.prop[this.stage] === 0 && this.stage < this.spec.stages.length - 1 ? 'stage' : null;
  }
  act(): boolean {
    const what = this.order;
    if (what === 'boosters') this.straps = false;
    else if (what === 'stage') {
      this.stage++;
      this.coast = 3;
      this.throttle = 1;
    } else return false;
    return true;
  }

  step(input: Controls, h: number): void {
    if (this.result) return;
    const { spec } = this;
    const s = spec.stages[this.stage];
    this.pitch = clamp(this.pitch + input.turn * 3 * h, -20, 120);
    this.throttle = clamp(this.throttle + input.throttle * 0.4 * h, s.low, 1);
    this.coast = Math.max(0, this.coast - h);
    const alt = this.altitude;
    const rho = airDensity(alt);
    const thick = rho / 1.225;
    const speed = Math.hypot(this.vr, this.wind);
    this.mach = speed / Math.sqrt(1.4 * 287 * Math.max(190, 288 - 0.0065 * Math.min(alt, 12_000)));
    this.q = 0.5 * rho * speed * speed;
    this.maxQ = Math.max(this.maxQ, this.q);
    this.load = this.q * (speed > 40 ? Math.abs(this.pitch - Math.atan2(this.wind, this.vr) / DEG) : 0);

    let push = 0;
    if (this.prop[this.stage] > 0 && this.coast === 0) {
      push = this.throttle * (s.thrust - (s.sea ? s.thrust - s.sea : 0) * thick);
      this.prop[this.stage] = Math.max(0, this.prop[this.stage] - ((this.throttle * s.thrust) / (s.isp * G0)) * h);
    }
    if (this.straps && this.strapProp > 0) {
      const b = spec.straps!;
      const share = this.strapThrottle;
      push += share * b.count * (b.thrust - (b.thrust - b.sea) * thick);
      this.strapProp = Math.max(0, this.strapProp - ((share * b.count * b.thrust) / (b.isp * G0)) * h);
    }
    const wide = Math.max(...spec.stages.map((x) => x.d));
    const area = Math.PI * (wide / 2) ** 2 + (this.straps ? spec.straps!.count * Math.PI * (spec.straps!.d / 2) ** 2 : 0);
    const drag = this.q * area * (this.mach < 0.8 ? 0.3 : this.mach < 1.2 ? 0.3 + (this.mach - 0.8) * 0.6 : Math.max(0.24, 0.54 - (this.mach - 1.2) * 0.13));
    const m = this.mass;
    const p = this.pitch * DEG;
    const [dr, dt] = speed > 1 ? [this.vr / speed, this.wind / speed] : [0, 0];
    const fr = (push * Math.cos(p) - drag * dr) / m;
    const ft = (push * Math.sin(p) - drag * dt) / m;
    this.g = Math.hypot(fr, ft) / G0;
    this.maxG = Math.max(this.maxG, this.g);
    const ar = fr - EARTH.mu / this.r ** 2 + this.vt ** 2 / this.r;
    const at = ft - (this.vr * this.vt) / this.r;
    this.vr += ar * h;
    this.vt += at * h;
    this.r += this.vr * h;
    this.theta += (this.wind / this.r) * h;
    this.t += h;
    if (this.covered && this.altitude > 110_000) this.covered = false;
    const el = elements(this.r, 0, this.vr, this.vt);
    this.apogee = el.apogee;
    this.perigee = el.perigee;

    if (this.perigee > HELD) this.end(null);
    else if (this.r < EARTH.radius && this.t > 5) this.end('impact');
    else if (this.load > this.maxLoad) this.end('aero');
    else if (this.stage === spec.stages.length - 1 && this.prop[this.stage] === 0) this.end('empty');
  }
  private end(failure: Failure | null) {
    this.result = { success: !failure, failure };
  }
}

/** Speed at which the rocket has tipped halfway to the horizon. Weak upper stages need a steeper climb. */
const TURN = { usual: 700, tries: [380, 520, 700, 950, 1300, 1800] };

/** Where the guidance computer wants the nose and the throttle. */
export function guide(f: RocketFlight): { pitch: number; throttle: number } {
  const s = f.spec.stages[f.stage];
  const m = f.mass;
  const speed = Math.hypot(f.vr, f.wind);
  const throttle = f.spec.saves && f.straps && speed > 60 ? s.low : clamp((MAX_G * G0 * m) / s.thrust, s.low, 1);
  if (f.altitude < 45_000 && f.stage === 0) {
    if (speed < 60) return { pitch: 0, throttle };
    const want = 90 * (1 - 1 / (1 + (speed - 60) / f.turn));
    // In thick air the nose stays close to the wind.
    const wind = Math.atan2(f.wind, f.vr) / DEG;
    const room = f.q > 100 ? clamp(90_000 / f.q, 1.5, 12) : 12;
    return { pitch: clamp(want, wind - room, wind + room), throttle };
  }
  // Above the air: hold a climb that levels out at the orbit's height, and put the rest of the push sideways.
  const acc = (s.thrust * throttle) / m;
  const climb = clamp((ORBIT - f.altitude) * 0.012, -250, 1600);
  const weight = EARTH.mu / f.r ** 2 - f.vt ** 2 / f.r;
  const up = clamp((weight + (climb - f.vr) * 0.05) / acc, -0.4, 0.8);
  return { pitch: Math.acos(up) / DEG, throttle };
}
export function steer(f: RocketFlight): Controls {
  const g = guide(f);
  // Holds still until the empty stage is clear.
  return { turn: f.coast > 0 ? 0 : clamp((g.pitch - f.pitch) * 1.5, -1, 1), throttle: clamp((g.throttle - f.throttle) * 10, -1, 1) };
}
/** Flies to the end with nobody aboard. */
export function rehearse(spec: RocketSpec, turn: number, rules?: Rules): RocketFlight {
  const f = new RocketFlight(spec, turn, rules);
  while (!f.result && f.t < 1_500) {
    f.act();
    f.step(steer(f), 0.1);
  }
  return f;
}
/** The flight computer tries several climbs and keeps the one that leaves the most fuel. */
export function plan(spec: RocketSpec, rules?: Rules): { turn: number; flight: RocketFlight } {
  const spare = (f: RocketFlight) => (f.result?.success ? 1e9 : 0) + (f.result?.success ? massLeft(f) : f.perigee);
  return TURN.tries.map((turn) => ({ turn, flight: rehearse(spec, turn, rules) })).reduce((a, b) => (spare(b.flight) > spare(a.flight) ? b : a));
}
const massLeft = (f: RocketFlight) => f.prop.slice(f.stage).reduce((a, b) => a + b, 0);
