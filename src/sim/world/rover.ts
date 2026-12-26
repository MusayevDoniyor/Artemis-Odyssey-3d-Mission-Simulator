/** Rover on uneven ground: grip, slopes, sideways slides, short flights over crests, and tipping over. */
import { clamp, DEG } from '../artemis2/constants';
import type { Ground } from '../lunar/ground';

export type DriveMode = 'drive' | 'crab' | 'spin' | 'step';
export const MODES: DriveMode[] = ['drive', 'crab', 'spin', 'step'];

export interface RoverSpec {
  name: string;
  wheelbase: number;
  track: number;
  wheel: number;
  /** Height of the centre of mass above the ground. */
  balance: number;
  /** Top speed on level ground, m/s. */
  top: number;
  /** Time runs this much faster while driving; speeds on screen stay true. */
  lapse: number;
  crewed: boolean;
  /** Free height between the ground and the belly, m. */
  belly: number;
  /** How far the body can go down and up on its legs or springs, m. */
  raise: [number, number] | null;
  lamps: boolean;
  /** Wheels sit on legs that can walk. */
  legs?: boolean;
}
export type Stance = 'low' | 'normal' | 'high';
export const STANCES: Stance[] = ['low', 'normal', 'high'];
/** Crew rover: 15 km/h and slopes to 20 degrees, the figures published for the Lunar Terrain Vehicle. */
export const CREW_ROVER: RoverSpec = { name: 'Crew rover', wheelbase: 2.7, track: 2.3, wheel: 0.45, balance: 1, top: 15 / 3.6, lapse: 1, crewed: true, belly: 0.7, raise: [-0.3, 0.35], lamps: true };
/** Perseverance: 152 metres per hour on flat ground. */
export const PERSEVERANCE: RoverSpec = { name: 'Perseverance', wheelbase: 2.2, track: 2.4, wheel: 0.2625, balance: 1, top: 0.0423, lapse: 100, crewed: false, belly: 0.6, raise: null, lamps: false };
/**
 * Six-legged robot after JPL's ATHLETE: 2.75 m wide, it stands up to about 2 m tall, rolls on good ground and
 * locks its wheels to use them as feet on bad ground. The speed is this game's choice.
 */
export const STRIDER: RoverSpec = { name: 'Walking robot', wheelbase: 2.6, track: 2.7, wheel: 0.34, balance: 1, top: 10 / 3.6, lapse: 1, crewed: false, belly: 0.85, raise: [-0.4, 0.55], lamps: true, legs: true };

export interface Rover {
  x: number;
  z: number;
  /** Height of the wheels' mean contact point. */
  y: number;
  vy: number;
  /** Heading in radians: 0 is along x, positive turns right. */
  yaw: number;
  /** Speed over the ground as seen on screen, m/s; divide by `lapse` for the true speed. */
  v: number;
  steer: number;
  pitch: number;
  roll: number;
  mode: DriveMode;
  /** Share of the wheels' turning lost to slipping, 0 to 1. */
  slip: number;
  odometer: number;
  airborne: boolean;
  tipped: boolean;
  /** How close it is to tipping over, 0 to 1. */
  lean: number;
  lights: boolean;
  stance: Stance;
  /** Height of the body above its normal place, m. */
  lift: number;
  /** Turning rate, radians per second. */
  rate: number;
  /** Angle each side's wheels have rolled through; falls when they roll back. */
  rolled: [number, number];
  /** Way covered by the feet, for the rhythm of the steps. */
  gait: number;
  /** The belly rubs on the ground. */
  scrapes: boolean;
}

/** Friction of a flexible wheel on loose soil. */
const GRIP = 0.55;
const MAX_STEER = 26 * DEG;

export function parkRover(ground: Ground, x: number, z: number, yaw: number): Rover {
  return { x, z, y: ground.height(x, z), vy: 0, yaw, v: 0, steer: 0, pitch: 0, roll: 0, mode: 'drive', slip: 0, odometer: 0, airborne: false, tipped: false, lean: 0, lights: false, stance: 'normal', lift: 0, rate: 0, rolled: [0, 0], gait: 0, scrapes: false };
}

export interface Pose {
  y: number;
  pitch: number;
  roll: number;
}
/** How the rover rests on its four wheels. Pitch is nose up, roll is right side down. */
export function restPose(ground: Ground, spec: RoverSpec, x: number, z: number, yaw: number): Pose {
  const [ax, az] = [(Math.cos(yaw) * spec.wheelbase) / 2, (Math.sin(yaw) * spec.wheelbase) / 2];
  const [bx, bz] = [(-Math.sin(yaw) * spec.track) / 2, (Math.cos(yaw) * spec.track) / 2];
  const fl = ground.height(x + ax - bx, z + az - bz);
  const fr = ground.height(x + ax + bx, z + az + bz);
  const rl = ground.height(x - ax - bx, z - az - bz);
  const rr = ground.height(x - ax + bx, z - az + bz);
  return {
    y: (fl + fr + rl + rr) / 4,
    pitch: Math.atan((fl + fr - rl - rr) / (2 * spec.wheelbase)),
    roll: Math.atan((fl + rl - fr - rr) / (2 * spec.track)),
  };
}

/** Full power goes this much past the rated speed. No real Moon car does; grip and gravity stay honest. */
const BOOST = 1.9;
/** go: -1 to 1, forward is positive. turn: -1 to 1, right is positive. */
export function drive(r: Rover, spec: RoverSpec, ground: Ground, g: number, go: number, turn: number, h: number, boost = false): void {
  if (r.tipped) {
    r.v = r.rate = 0;
    r.lean = Math.min(1, r.lean + h * 1.4);
    return;
  }
  // Playback faster than life moves the picture, not the forces: a slow rover never slides or jumps.
  const slow = spec.lapse > 1;
  // Steering hard takes the extra power away, or no turn would be tight enough.
  const power = boost && !slow && !spec.legs && !r.scrapes && Math.abs(turn) < 0.5;
  const top = spec.top * spec.lapse * (r.mode === 'step' ? 0.4 : r.mode === 'spin' ? 0 : power ? BOOST : 1) * (r.scrapes ? 0.25 : 1);
  // Feet dig in better than wheels roll.
  const grip = GRIP * (r.mode === 'step' ? (spec.legs ? 1.9 : 1.45) : 1);
  const raised = spec.raise && r.stance !== 'normal' ? spec.raise[r.stance === 'low' ? 0 : 1] : 0;
  r.lift += clamp(raised - r.lift, -0.5 * h, 0.5 * h);
  r.rate = 0;
  const hold = grip * g * Math.cos(r.pitch);
  const pull = g * Math.sin(r.pitch);
  if (!r.airborne) {
    const want = go * (go < 0 ? 0.5 : 1) * top;
    const push = clamp((want - r.v) * 2.5, -1.5, power ? 2.6 : 1.5) + (Math.abs(want) + Math.abs(r.v) > 0.02 ? pull : 0);
    const given = clamp(push, -hold, hold);
    const before = r.v;
    r.v += slow ? (Math.abs(pull) < hold ? (want - r.v) * Math.min(1, 3 * h) : -r.v) : (given - (Math.abs(want) + Math.abs(before) > 0.02 ? pull : 0)) * h;
    if (go === 0 && Math.abs(r.v) < 0.03) r.v = 0;
    const load = Math.abs(pull) / Math.max(hold, 1e-3);
    r.slip += (clamp(go === 0 ? 0 : load * load * 0.7 + (Math.abs(push) > hold ? 0.25 : 0), 0, 1) - r.slip) * Math.min(1, 4 * h);
  }
  // Backing up, the wheels turn the other way, so that right still turns the rover and the view behind it to the right.
  r.steer += (turn * MAX_STEER * (r.v < 0 ? -1 : 1) - r.steer) * Math.min(1, 5 * h);

  let way = r.yaw;
  if (r.mode === 'crab') way += r.steer * 1.6;
  else if (!r.airborne) {
    // All four wheels steer, and at a standstill they turn the rover on the spot.
    const pivot = r.mode === 'spin' ? 1 : clamp(1 - Math.abs(r.v) / 0.8, 0, 1);
    let rate = (r.v * 2 * Math.tan(r.steer)) / spec.wheelbase * (1 - pivot) + turn * 0.7 * pivot;
    const most = slow ? 1 : (grip * g) / Math.max(Math.abs(r.v), 0.3);
    rate = clamp(rate, -Math.max(most, pivot * 0.7), Math.max(most, pivot * 0.7));
    r.rate = rate;
    r.yaw += rate * h;
    way = r.yaw;
    const side = r.v * rate;
    // Soil gives way sideways before a wide rover rolls; on a steep side slope the two add up.
    const lean = (Math.abs(side * Math.cos(r.roll) - g * Math.sin(r.roll)) * (spec.balance + r.lift)) / (g * Math.cos(r.roll) * (spec.track / 2));
    r.lean = slow ? 0 : clamp(lean, 0, 1.2);
    if (r.lean >= 1) {
      r.tipped = true;
      r.lean = 0;
      return;
    }
  }
  const step = r.v * h * (1 - (go === 0 ? 0 : r.slip * 0.6)) * Math.cos(r.pitch);
  r.x += Math.cos(way) * step;
  r.z += Math.sin(way) * step;
  r.odometer += Math.abs(step);
  for (const i of [0, 1]) r.rolled[i] += ((r.v + (i ? -1 : 1) * r.rate * (spec.track / 2)) * h) / spec.wheel;
  r.gait += (Math.abs(r.v) + Math.abs(r.rate) * (spec.track / 2)) * h;

  const rest = restPose(ground, spec, r.x, r.z, r.yaw);
  r.scrapes = !r.airborne && !slow && ground.height(r.x, r.z) - rest.y > spec.belly + r.lift;
  r.vy -= g * h;
  const y = r.y + r.vy * h;
  r.airborne = !slow && y > rest.y + 0.03;
  if (y <= rest.y || slow) {
    r.vy = slow ? 0 : clamp((rest.y - r.y) / h, -6, 6);
    r.y = rest.y;
  } else r.y = y;
  const k = r.airborne ? 0 : Math.min(1, 9 * h);
  r.pitch += (rest.pitch - r.pitch) * k;
  r.roll += (rest.roll - r.roll) * k;
}

/** Two people set the rover back on its wheels. */
export function rightRover(r: Rover, ground: Ground): void {
  Object.assign(r, parkRover(ground, r.x, r.z, r.yaw), { odometer: r.odometer, mode: r.mode, lights: r.lights, stance: r.stance, lift: r.lift });
}
