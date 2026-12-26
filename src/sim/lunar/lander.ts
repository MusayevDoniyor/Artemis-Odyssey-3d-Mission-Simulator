/**
 * Lander flight in the frame of the landing site: x downrange, y up, z to the right.
 * The centre of the world sits at (0, -R, 0), so orbit, braking and touchdown share one set of equations.
 */
import { clamp, DEG, G0 } from '../artemis2/constants';
import { RULES, type Rules } from '../common/rules';
import { densityAt, WORLDS, type World } from '../world/worlds';
import { footing, type Ground } from './ground';

export type Vec = [number, number, number];

export interface Vehicle {
  dry: number;
  thrust: number;
  isp: number;
  minThrottle: number;
  /** Propellant left in low orbit, before braking. */
  prop: number;
  legRadius: number;
  height: number;
  /** Attitude thrusters turn the craft this fast, rad/s. */
  slew: number;
  /** Drag area, m². Matters only where there is air. */
  drag: number;
}

/**
 * Vehicle data follow the published figures for Blue Origin's Blue Moon Mark 2: 16 t dry and BE-7
 * engines of 44.5 kN that throttle to 20%. The engine count, the specific impulse and the propellant
 * aboard are estimates: enough for descent, ascent and the trip back to Orion, with a small reserve.
 */
export const LANDER: Vehicle = {
  dry: 16_000,
  thrust: 3 * 44_500,
  isp: 455,
  minThrottle: 0.2,
  prop: 30_600,
  legRadius: 5.2,
  height: 15.6,
  slew: 14 * DEG,
  drag: 40,
};
export const ORBIT_ALTITUDE = 100_000;
/** Δv from low lunar orbit back to Orion's high orbit. */
export const TRANSFER_DV = 730;
/** Δv from the surface to low orbit, with steering and gravity losses. */
export const ASCENT_DV = 1_880;
/** Points are counted against these; `rules.touchdown` decides whether the legs hold. */
export const TOUCHDOWN = RULES.normal.touchdown;

export interface LanderState {
  t: number;
  p: Vec;
  v: Vec;
  /** Direction the nose points. Thrust pushes this way. */
  axis: Vec;
  prop: number;
  /** 0 is off; otherwise minThrottle to 1. */
  throttle: number;
}

const exhaust = (v: Vehicle) => v.isp * G0;
const EXHAUST = exhaust(LANDER);
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec): Vec => {
  const n = len(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

export const mass = (s: LanderState, v = LANDER) => v.dry + s.prop;
export const deltaV = (s: LanderState, v = LANDER) => exhaust(v) * Math.log(mass(s, v) / v.dry);
/** Propellant that must stay aboard to get the crew back to Orion. */
export const RETURN_PROP = LANDER.dry * (Math.exp((ASCENT_DV + TRANSFER_DV) / EXHAUST) - 1);

/** Propellant aboard while docked: the transfer down to low orbit comes first. */
export const DOCKED_PROP = (LANDER.dry + LANDER.prop) * Math.exp(TRANSFER_DV / EXHAUST) - LANDER.dry;

export class Body {
  /** Radius of the world at the site. */
  readonly radius: number;
  /** Gravity at the site, m/s². */
  readonly g: number;
  constructor(readonly ground: Ground, readonly elevation: number, readonly world: World = WORLDS.moon) {
    this.radius = world.radius + elevation;
    this.g = world.mu / this.radius ** 2;
  }
  density(p: Vec): number {
    return densityAt(this.world, this.altitude(p) + this.elevation);
  }
  /** Height above the site's level, over the curved ground. */
  altitude(p: Vec): number {
    return Math.hypot(p[0], p[1] + this.radius, p[2]) - this.radius;
  }
  /** Where the point directly below lies on the map, in metres along the surface. */
  under(p: Vec): [number, number] {
    const flat = Math.hypot(p[0], p[2]);
    if (flat < 1) return [p[0], p[2]];
    const k = (Math.atan2(flat, p[1] + this.radius) * this.radius) / flat;
    return [p[0] * k, p[2] * k];
  }
  clearance(p: Vec): number {
    const [x, z] = this.under(p);
    return this.altitude(p) - this.ground.height(x, z);
  }
  up(p: Vec): Vec {
    return unit([p[0], p[1] + this.radius, p[2]]);
  }
  gravity(p: Vec): Vec {
    const r = [p[0], p[1] + this.radius, p[2]] as Vec;
    const d = len(r);
    const k = -this.world.mu / (d * d * d);
    return [r[0] * k, r[1] * k, r[2] * k];
  }
}

/** One step with the engine as set. Velocity Verlet is ample at these step sizes. */
export function fly(s: LanderState, body: Body, dt: number, craft = LANDER, area = craft.drag): void {
  const burning = s.throttle > 0 && s.prop > 0;
  const force = burning ? s.throttle * craft.thrust : 0;
  const air = body.world.air ? 0.5 * body.density(s.p) * area * len(s.v) : 0;
  const push = (p: Vec, m: number): Vec => {
    const g = body.gravity(p);
    // Thick air stops a craft within one step, so drag may at most cancel its speed.
    const k = Math.min(air / m, 0.5 / dt);
    return [0, 1, 2].map((i) => g[i] + (s.axis[i] * force) / m - k * s.v[i]) as Vec;
  };
  const a = push(s.p, mass(s, craft));
  for (let i = 0; i < 3; i++) s.p[i] += s.v[i] * dt + 0.5 * a[i] * dt * dt;
  s.prop = Math.max(0, s.prop - (force / exhaust(craft)) * dt);
  const b = push(s.p, mass(s, craft));
  for (let i = 0; i < 3; i++) s.v[i] += 0.5 * (a[i] + b[i]) * dt;
  if (s.prop === 0) s.throttle = 0;
  s.t += dt;
}

/** Turns the nose toward a direction, no faster than the thrusters allow. */
export function turnTo(s: LanderState, goal: Vec, dt: number, craft = LANDER): void {
  const g = unit(goal);
  const angle = Math.acos(clamp(dot(s.axis, g), -1, 1));
  const step = craft.slew * dt;
  if (angle <= step || angle < 1e-6) {
    s.axis = g;
    return;
  }
  const k = step / angle;
  s.axis = unit([s.axis[0] + (g[0] - s.axis[0]) * k, s.axis[1] + (g[1] - s.axis[1]) * k, s.axis[2] + (g[2] - s.axis[2]) * k]);
}

/** Points and throttles the engine to produce a total acceleration, gravity included. */
export function command(s: LanderState, body: Body, accel: Vec, dt: number, craft = LANDER): void {
  const g = body.gravity(s.p);
  const want: Vec = [accel[0] - g[0], accel[1] - g[1], accel[2] - g[2]];
  turnTo(s, want, dt, craft);
  s.throttle = s.prop > 0 ? clamp((len(want) * mass(s, craft)) / craft.thrust, craft.minThrottle, 1) : 0;
}

/**
 * Braking law flown by Apollo's successors: the acceleration changes linearly with time so that the
 * craft reaches the gate at the planned moment, position and velocity.
 */
export function steerToGate(s: LanderState, gate: { p: Vec; v: Vec }, left: number): Vec {
  const t = Math.max(left, 2);
  return [0, 1, 2].map((i) => (6 * (gate.p[i] - s.p[i])) / (t * t) - (2 * (gate.v[i] + 2 * s.v[i])) / t) as Vec;
}

export function touchdownLoss(t: Touchdown, { touchdown: max }: Rules): 'crash' | 'tipped' | null {
  if (t.vertical > max.vertical) return 'crash';
  return t.horizontal > max.horizontal || t.slope > max.slope || t.tilt > max.tilt ? 'tipped' : null;
}
export interface Touchdown {
  vertical: number;
  horizontal: number;
  slope: number;
  tilt: number;
}
export function measureTouchdown(s: LanderState, body: Body, craft = LANDER): Touchdown {
  const [x, z] = body.under(s.p);
  return {
    vertical: Math.max(0, -s.v[1]), horizontal: Math.hypot(s.v[0], s.v[2]),
    slope: footing(body.ground, x, z, craft.legRadius).slope,
    tilt: Math.acos(clamp(s.axis[1], -1, 1)) / DEG,
  };
}
