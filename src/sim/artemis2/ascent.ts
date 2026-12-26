import { airDensity, clamp, DEG, EARTH, G0, ICPS, INSERTION, ORION, SLS } from './constants';
import { elements } from './gravity';

export type AscentLoss = 'aero' | 'overG' | 'impact' | 'srbRecontact' | 'suborbital';

export interface AscentState {
  t: number;
  r: number;
  /** Downrange angle from the pad, rad. */
  theta: number;
  vr: number;
  /** Inertial horizontal speed, including Earth's rotation. */
  vt: number;
  /** Tilt from vertical, degrees, positive downrange. */
  pitch: number;
  throttle: number;
  coreProp: number;
  srbProp: number;
  srbAttached: boolean;
  srbSepTime: number;
  lasAttached: boolean;
  q: number;
  mach: number;
  alpha: number;
  qAlpha: number;
  g: number;
  maxQ: number;
  maxG: number;
  overG: number;
  /** Structural limit on dynamic pressure x angle of attack, Pa·deg. */
  loadLimit: number;
  apogee: number;
  perigee: number;
  status: 'flying' | 'cutoff' | 'lost';
  loss: AscentLoss | null;
}

export interface AscentInput {
  /** -1 toward vertical, +1 toward the horizon. */
  pitch: number;
  throttle: number;
}

export function createAscent(loadLimit = SLS.maxQAlpha): AscentState {
  return {
    t: 0, r: EARTH.radius, theta: 0, vr: 0, vt: EARTH.spinAtPad, pitch: 0, throttle: 1,
    coreProp: SLS.coreProp, srbProp: SLS.srbProp, srbAttached: true, srbSepTime: -1, lasAttached: true,
    q: 0, mach: 0, alpha: 0, qAlpha: 0, g: 1, maxQ: 0, maxG: 1, overG: 0, loadLimit,
    apogee: 0, perigee: -EARTH.radius, status: 'flying', loss: null,
  };
}

/** Five-segment booster thrust shape: strong start, a dip through Max-Q, then tail-off. */
const SRB_SHAPE: ReadonlyArray<readonly [number, number]> = [
  [0, 1.12], [20, 1.24], [50, 0.95], [75, 0.94], [90, 1.0], [110, 0.82], [120, 0.42], [126, 0.05],
];
function shape(t: number): number {
  if (t >= SLS.srbBurn) return 0;
  let i = 1;
  while (SRB_SHAPE[i][0] < t) i++;
  const [a, x] = SRB_SHAPE[i - 1];
  const [b, y] = SRB_SHAPE[i];
  return x + ((y - x) * (t - a)) / (b - a);
}
const SHAPE_AREA = SRB_SHAPE.slice(1).reduce((s, [b, y], i) => s + ((b - SRB_SHAPE[i][0]) * (y + SRB_SHAPE[i][1])) / 2, 0);

export function srbFlow(t: number): number {
  return (SLS.srbProp * shape(t)) / SHAPE_AREA;
}

export function ascentMass(s: AscentState): number {
  return (
    SLS.coreDry + s.coreProp + SLS.adapters + ICPS.dry + ICPS.prop + ORION.crewModule + ORION.serviceDry + ORION.prop +
    (s.srbAttached ? SLS.srbDry + s.srbProp : 0) + (s.lasAttached ? SLS.las : 0)
  );
}

function dragCoefficient(mach: number): number {
  if (mach < 0.8) return 0.3;
  if (mach < 1.2) return 0.3 + (mach - 0.8) * 0.6;
  return Math.max(0.24, 0.54 - (mach - 1.2) * 0.13);
}

function coreThrust(s: AscentState, rho: number): number {
  if (s.coreProp <= 0) return 0;
  return s.throttle * (SLS.coreThrustVac - (SLS.coreThrustVac - SLS.coreThrustSl) * (rho / 1.225));
}

const lose = (s: AscentState, loss: AscentLoss) => {
  s.status = 'lost';
  s.loss = loss;
};

/** Advances the ascent by a small fixed step (use dt <= 0.05 s). `patience` is how many seconds of too much thrust it bears. Mutates `s`. */
export function stepAscent(s: AscentState, input: AscentInput, dt: number, patience = 5): void {
  if (s.status !== 'flying') return;
  s.pitch = clamp(s.pitch + input.pitch * 2.2 * dt, -20, 120);
  s.throttle = clamp(s.throttle + input.throttle * 0.12 * dt, SLS.minThrottle, 1);

  const alt = s.r - EARTH.radius;
  const rho = airDensity(alt);
  const vAir = s.vt - EARTH.spinAtPad * (s.r / EARTH.radius);
  const speed = Math.hypot(s.vr, vAir);
  s.mach = speed / Math.sqrt(1.4 * 287 * Math.max(190, 288 - 0.0065 * Math.min(alt, 12_000)));
  s.q = 0.5 * rho * speed * speed;
  s.maxQ = Math.max(s.maxQ, s.q);
  s.alpha = speed > 40 ? s.pitch - Math.atan2(vAir, s.vr) / DEG : 0;
  s.qAlpha = s.q * Math.abs(s.alpha);

  const flow = s.srbAttached ? srbFlow(s.t) : 0;
  const srbThrust = flow * SLS.srbIspVac * G0 * (1 - 0.09 * (rho / 1.225));
  const core = coreThrust(s, rho);
  const m = ascentMass(s);
  const drag = s.q * dragCoefficient(s.mach) * (s.srbAttached ? SLS.area : SLS.coreArea);
  const thrust = core + srbThrust;
  const p = s.pitch * DEG;
  const dirR = speed > 1 ? s.vr / speed : 0;
  const dirT = speed > 1 ? vAir / speed : 0;
  const fr = (thrust * Math.cos(p) - drag * dirR) / m;
  const ft = (thrust * Math.sin(p) - drag * dirT) / m;
  s.g = Math.hypot(fr, ft) / G0;
  s.maxG = Math.max(s.maxG, s.g);

  const ar = fr - EARTH.mu / (s.r * s.r) + (s.vt * s.vt) / s.r;
  const at = ft - (s.vr * s.vt) / s.r;
  s.vr += ar * dt;
  s.vt += at * dt;
  s.r += s.vr * dt;
  s.theta += ((s.vt - EARTH.spinAtPad * (s.r / EARTH.radius)) / s.r) * dt;
  s.t += dt;
  s.srbProp = Math.max(0, s.srbProp - flow * dt);
  s.coreProp = Math.max(0, s.coreProp - (s.throttle * SLS.coreThrustVac * dt) / (SLS.coreIspVac * G0));
  if (s.lasAttached && s.t > 195) s.lasAttached = false;

  const el = elements(s.r, 0, s.vr, s.vt);
  s.apogee = el.apogee;
  s.perigee = el.perigee;
  s.overG = s.g > SLS.maxG ? s.overG + dt : 0;

  if (s.r < EARTH.radius && s.t > 5) lose(s, 'impact');
  else if (s.qAlpha > s.loadLimit) lose(s, 'aero');
  else if (s.overG > patience) lose(s, 'overG');
  else if (s.coreProp <= 0) cutoff(s);
}

export function separateBoosters(s: AscentState): boolean {
  if (s.status !== 'flying' || !s.srbAttached) return false;
  if (s.t < SLS.srbBurn - 5) {
    lose(s, 'srbRecontact');
    return true;
  }
  s.srbAttached = false;
  s.srbSepTime = s.t;
  return true;
}

/** Main engine cutoff. The upper stage can only rescue a trajectory that is nearly orbital. */
export function cutoff(s: AscentState): void {
  if (s.status !== 'flying') return;
  if (s.apogee < 180_000 || s.perigee < -800_000) lose(s, 'suborbital');
  else s.status = 'cutoff';
}

export interface AscentGuide {
  pitch: number;
  throttle: number;
  cue: 'none' | 'separate' | 'cutoff';
}

/** Time/tilt program for the booster phase. */
const PROGRAM: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [9, 0], [20, 7], [35, 18], [50, 29], [65, 39], [80, 47], [100, 56], [126, 63],
];

/** Flight-director cue: an open-loop gravity turn, then closed-loop steering to the insertion orbit. */
export function ascentGuide(s: AscentState): AscentGuide {
  const m = ascentMass(s);
  const gLimited = clamp((3.6 * G0 * m) / SLS.coreThrustVac, SLS.minThrottle, 1);
  if (s.srbAttached) {
    let i = 1;
    while (i < PROGRAM.length - 1 && PROGRAM[i][0] < s.t) i++;
    const [a, x] = PROGRAM[i - 1];
    const [b, y] = PROGRAM[i];
    return {
      pitch: clamp(x + ((y - x) * (s.t - a)) / (b - a), 0, 63),
      throttle: s.t > 48 && s.t < 78 ? 0.8 : 1,
      cue: s.t >= SLS.srbBurn - 1 ? 'separate' : 'none',
    };
  }
  const ra = EARTH.radius + INSERTION.apogee;
  const rp = EARTH.radius + INSERTION.perigee;
  const rT = EARTH.radius + INSERTION.altitude;
  const h = Math.sqrt((2 * EARTH.mu * ra * rp) / (ra + rp));
  const vtT = h / rT;
  const vrT = Math.sqrt(Math.max(0, EARTH.mu * (2 / rT - 2 / (ra + rp)) - vtT * vtT));
  const ve = SLS.coreIspVac * G0;
  const flow = (gLimited * SLS.coreThrustVac) / ve;
  const tau = m / flow;
  const acc = ve / tau;
  let T = 100;
  let A = 0;
  let B = 0;
  let dv = Math.max(20, vtT - s.vt) * 1.08;
  for (let k = 0; k < 4; k++) {
    T = Math.max(4, tau * (1 - Math.exp(-dv / ve)));
    const b0 = dv;
    const b1 = b0 * tau - ve * T;
    const c0 = b0 * T - b1;
    const c1 = c0 * tau - (ve * T * T) / 2;
    const p = vrT - s.vr;
    const q = rT - s.r - s.vr * T;
    const det = b0 * c1 - b1 * c0;
    if (Math.abs(det) < 1) break;
    A = (p * c1 - b1 * q) / det;
    B = (b0 * q - c0 * p) / det;
    const mean = clamp(A + (B * T) / 2 + 0.12, -0.7, 0.7);
    dv = Math.max(20, vtT - s.vt) / Math.sqrt(1 - mean * mean);
  }
  const gravity = (EARTH.mu / (s.r * s.r) - (s.vt * s.vt) / s.r) / acc;
  const up = clamp((T < 12 ? 0 : A) + gravity, -0.5, 0.85);
  return {
    pitch: Math.acos(up) / DEG,
    throttle: gLimited,
    cue: s.apogee >= INSERTION.apogee ? 'cutoff' : 'none',
  };
}
