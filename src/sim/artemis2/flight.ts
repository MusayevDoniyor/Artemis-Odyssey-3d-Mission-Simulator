import { clamp, EARTH, G0, ICPS, MOON, ORION } from './constants';
import { elements, moonPosition, moonVelocity, rk4, stepSize, type Vec4 } from './gravity';

export interface FlightState extends Vec4 {
  /** Mission elapsed time, s. */
  t: number;
  icpsAttached: boolean;
  icpsProp: number;
  esmProp: number;
}

/** A planned burn: centre time and Δv split along (prograde) and across (radial-out) the path. */
export interface BurnPlan {
  t: number;
  prograde: number;
  radial: number;
}

export interface Engine {
  name: 'RL10' | 'OMS-E' | 'AUX';
  thrust: number;
  isp: number;
}

export function flightMass(s: FlightState): number {
  return (
    ORION.crewModule + ORION.serviceDry + s.esmProp + (s.icpsAttached ? ICPS.dry + s.icpsProp : 0)
  );
}

export function engineFor(s: FlightState, dv: number): Engine {
  if (s.icpsAttached) return { name: 'RL10', thrust: ICPS.thrust, isp: ICPS.isp };
  if (dv < ORION.auxBelow) return { name: 'AUX', thrust: ORION.auxThrust, isp: ORION.auxIsp };
  return { name: 'OMS-E', thrust: ORION.mainThrust, isp: ORION.mainIsp };
}

export function propellant(s: FlightState): number {
  return s.icpsAttached ? s.icpsProp : s.esmProp;
}

/** Rocket equation: Δv left in the active stage. */
export function deltaVLeft(s: FlightState): number {
  const e = engineFor(s, Infinity);
  const m = flightMass(s);
  return e.isp * G0 * Math.log(m / (m - propellant(s)));
}

export const planDeltaV = (p: BurnPlan) => Math.hypot(p.prograde, p.radial);

export function burnDuration(s: FlightState, dv: number): number {
  const e = engineFor(s, dv);
  const m = flightMass(s);
  return ((m * e.isp * G0) / e.thrust) * (1 - Math.exp(-dv / (e.isp * G0)));
}

/** Unit steering direction for a plan, relative to the current velocity about Earth. */
export function steering(s: Vec4, plan: BurnPlan): [number, number] {
  const v = Math.hypot(s.vx, s.vy) || 1;
  const px = s.vx / v;
  const py = s.vy / v;
  const dv = planDeltaV(plan) || 1;
  const a = plan.prograde / dv;
  const b = plan.radial / dv;
  // Radial-out is to the right of prograde for a counter-clockwise orbit.
  return [px * a + py * b, py * a - px * b];
}

/** Coasts for `dt` seconds with adaptive sub-steps. Mutates `s`. Stops early if `stop` returns true. */
export function coast(s: FlightState, dt: number, stop?: (s: FlightState) => boolean): void {
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(left, stepSize(s, s.t));
    Object.assign(s, rk4(s, s.t, h));
    s.t += h;
    left -= h;
    if (stop?.(s)) return;
  }
}

/** Fires `engine` along `dir` for `dt` seconds. Returns the Δv actually delivered; zero with an empty tank. */
export function fire(s: FlightState, engine: Engine, dir: (p: Vec4) => [number, number], dt: number): number {
  const flow = engine.thrust / (engine.isp * G0);
  const burn = Math.min(dt, propellant(s) / flow);
  if (burn <= 0) {
    coast(s, dt);
    return 0;
  }
  const m0 = flightMass(s);
  const t0 = s.t;
  const next = rk4(s, s.t, burn, (p, t) => {
    const a = engine.thrust / (m0 - flow * (t - t0));
    const [x, y] = dir(p);
    return [x * a, y * a];
  });
  Object.assign(s, next);
  s.t += burn;
  if (s.icpsAttached) s.icpsProp = Math.max(0, s.icpsProp - flow * burn);
  else s.esmProp = Math.max(0, s.esmProp - flow * burn);
  if (dt - burn > 1e-9) coast(s, dt - burn);
  return engine.isp * G0 * Math.log(m0 / (m0 - flow * burn));
}

export const altitude = (s: Vec4) => Math.hypot(s.x, s.y) - EARTH.radius;
export function moonRange(s: Vec4, t: number): number {
  const m = moonPosition(t);
  return Math.hypot(s.x - m.x, s.y - m.y);
}
const climbing = (s: Vec4) => s.x * s.vx + s.y * s.vy > 0;
function recedingFromMoon(s: Vec4, t: number): boolean {
  const m = moonPosition(t);
  const v = moonVelocity(t);
  return (s.x - m.x) * (s.vx - v.x) + (s.y - m.y) * (s.vy - v.y) > 0;
}

export interface Prediction {
  /** x, y, t triples. */
  path: number[];
  /** Orbit right after the burn, two-body. */
  perigee: number;
  apogee: number;
  ignition: number;
  burnTime: number;
  /** Closest pass, only when the craft enters the Moon's neighbourhood. */
  moon: { altitude: number; t: number; x: number; y: number } | null;
  /** Vacuum perigee on the way home. */
  home: { perigee: number; t: number } | null;
  end: 'orbit' | 'moonImpact' | 'home' | 'escape' | 'atmosphere';
}

const MOON_NEAR = 66_000_000;

/** Flies the plan ahead with the same physics the game uses. */
export function predict(from: FlightState, plan: BurnPlan | null, horizon = 12 * 86_400): Prediction {
  const s: FlightState = { ...from };
  const out: Prediction = {
    path: [s.x, s.y, s.t], perigee: 0, apogee: 0, ignition: s.t, burnTime: 0, moon: null, home: null, end: 'orbit',
  };
  let last = s.t;
  const log = () => {
    const gap = Math.max(20, 0.05 * Math.sqrt(Math.hypot(s.x, s.y) ** 3 / EARTH.mu));
    if (s.t - last < Math.min(gap, 3000)) return;
    out.path.push(s.x, s.y, s.t);
    last = s.t;
  };
  if (plan) {
    const dv = planDeltaV(plan);
    const engine = engineFor(s, dv);
    out.burnTime = burnDuration(s, dv);
    out.ignition = Math.max(s.t, plan.t - out.burnTime / 2);
    if (out.ignition > s.t) coast(s, out.ignition - s.t, () => (log(), false));
    const n = Math.max(1, Math.ceil(out.burnTime / 20));
    for (let i = 0; i < n && dv > 0; i++) {
      fire(s, engine, (p) => steering(p, plan), out.burnTime / n);
      log();
    }
  }
  const el = elements(s.x, s.y, s.vx, s.vy);
  out.perigee = el.perigee;
  out.apogee = el.apogee;
  const endAt = s.t + horizon;
  let up = climbing(s);
  // Coming down from lunar distance counts as the way home, whether or not the flyby is still ahead.
  let homeward = out.apogee > 200_000_000;
  while (s.t < endAt) {
    const h = Math.min(stepSize(s, s.t), 1800, endAt - s.t);
    Object.assign(s, rk4(s, s.t, h));
    s.t += h;
    log();
    const d = moonRange(s, s.t);
    const r = Math.hypot(s.x, s.y);
    if (d < MOON_NEAR && (!out.moon || d - MOON.radius < out.moon.altitude)) {
      out.moon = { altitude: d - MOON.radius, t: s.t, x: s.x, y: s.y };
    }
    if (d < MOON.radius) {
      out.end = 'moonImpact';
      break;
    }
    if (r > 300_000_000) homeward = true;
    const nowUp = climbing(s);
    if (r < 60_000_000 && !nowUp && homeward) {
      out.home = { perigee: elements(s.x, s.y, s.vx, s.vy).perigee, t: s.t };
    }
    if (r - EARTH.radius < EARTH.entryInterface && !nowUp) {
      out.end = homeward ? 'home' : 'atmosphere';
      break;
    }
    if (!up && nowUp) {
      if (homeward && r < 150_000_000) {
        out.home = { perigee: r - EARTH.radius, t: s.t };
        out.end = 'home';
        break;
      }
      if (out.apogee < 200_000_000 && !out.moon) break;
    }
    up = nowUp;
    if (r > 900_000_000) {
      out.end = 'escape';
      break;
    }
  }
  out.path.push(s.x, s.y, s.t);
  return out;
}

/** Newton iteration on one Δv component so that `measure(prediction)` reaches `goal`. */
export function solvePlan(
  s: FlightState, plan: BurnPlan, axis: 'prograde' | 'radial', goal: number,
  measure: (p: Prediction) => number | null, step: number, limit = 60, tolerance = 500
): BurnPlan | null {
  let a = plan[axis];
  const value = (dv: number) => measure(predict(s, { ...plan, [axis]: dv }));
  let fa = value(a);
  for (let i = 0; i < 24; i++) {
    if (fa === null) return null;
    if (Math.abs(fa - goal) < tolerance) return { ...plan, [axis]: a };
    const fb = value(a + step);
    if (fb === null || fb === fa) return null;
    a += clamp(((goal - fa) * step) / (fb - fa), -limit, limit);
    fa = value(a);
  }
  return null;
}
