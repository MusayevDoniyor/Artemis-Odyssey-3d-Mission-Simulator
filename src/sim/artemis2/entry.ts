import { airDensity, clamp, DEG, EARTH, G0, ORION } from './constants';

export type EntryLoss = 'burnup' | 'overG' | 'skipOut' | 'noChute' | 'chuteTorn' | 'impact';

export interface EntryState {
  t: number;
  altitude: number;
  speed: number;
  /** Flight-path angle, rad; negative is descending. */
  gamma: number;
  /** Ground distance flown since entry interface, m. */
  range: number;
  /** Bank angle, degrees. 0 = lift up, 180 = lift down. */
  bank: number;
  g: number;
  maxG: number;
  /** Stagnation heating, W/m². */
  heat: number;
  maxHeat: number;
  heatLoad: number;
  overG: number;
  drogue: number;
  mains: number;
  status: 'flying' | 'down' | 'lost';
  loss: EntryLoss | null;
  /** Range predicted with the current bank held. */
  predictedRange: number;
  entryAngle: number;
  entrySpeed: number;
}

const BODY = { area: 19.8, cd: 1.35, cl: 0.36, nose: 6.0 };
/** Distance from entry interface to the recovery ship: a mid-corridor entry at 60° bank. */
export const RECOVERY_RANGE = 2_400_000;
export const DROGUE_ALTITUDE = 7_600;
export const MAIN_ALTITUDE = 2_900;
const LIMIT_G = 10;
/** Highest opening of the drogues, m, and fastest opening of the mains, m/s. */
const DROGUE_TOP = 14_000;
export const MAIN_SPEED = 125;
const HEAT_LIMIT = 9e6;

export function createEntry(altitude: number, speed: number, gamma: number): EntryState {
  const s: EntryState = {
    t: 0, altitude, speed, gamma, range: 0, bank: 60, g: 0, maxG: 0, heat: 0, maxHeat: 0, heatLoad: 0, overG: 0,
    drogue: 0, mains: 0, status: 'flying', loss: null, predictedRange: 0, entryAngle: gamma, entrySpeed: speed,
  };
  s.predictedRange = predictRange(s);
  return s;
}

function advance(s: EntryState, dt: number): void {
  const r = EARTH.radius + s.altitude;
  const rho = airDensity(s.altitude);
  const q = 0.5 * rho * s.speed * s.speed;
  // Chutes: two drogues (7 m) then three mains (35 m).
  const chute = s.mains > 0 ? 2300 * clamp(s.mains / 6, 0, 1) : s.drogue > 0 ? 45 * clamp(s.drogue / 2, 0, 1) : 0;
  const m = ORION.crewModule;
  const drag = (q * (BODY.cd * BODY.area + chute)) / m;
  const lift = chute > 0 ? 0 : (q * BODY.cl * BODY.area * Math.cos(s.bank * DEG)) / m;
  const g = EARTH.mu / (r * r);
  s.g = Math.hypot(drag, chute > 0 ? 0 : (q * BODY.cl * BODY.area) / m) / G0;
  s.heat = 1.7415e-4 * Math.sqrt(rho / BODY.nose) * s.speed ** 3;
  const v = Math.max(1, s.speed);
  s.gamma += (lift / v - (g / v - v / r) * Math.cos(s.gamma)) * dt;
  s.gamma = clamp(s.gamma, -Math.PI / 2, Math.PI / 2);
  s.speed = Math.max(0, s.speed + (-drag - g * Math.sin(s.gamma)) * dt);
  s.altitude += s.speed * Math.sin(s.gamma) * dt;
  s.range += ((s.speed * Math.cos(s.gamma) * EARTH.radius) / r) * dt;
  s.t += dt;
}

export function predictRange(from: EntryState): number {
  const s = { ...from };
  for (let i = 0; i < 4000 && s.altitude > 8_000; i++) {
    advance(s, 0.5);
    if (s.altitude > 400_000) return Infinity;
  }
  return s.range;
}

const lose = (s: EntryState, loss: EntryLoss) => {
  s.status = 'lost';
  s.loss = loss;
};

/** roll: -1 lift up, +1 lift down. shielded=false when the service module still covers the heat shield. */
export function stepEntry(s: EntryState, roll: number, shielded: boolean, dt: number, limitG = LIMIT_G): void {
  if (s.status !== 'flying') return;
  s.bank = clamp(s.bank + roll * 12 * dt, 0, 180);
  if (s.drogue > 0) s.drogue += dt;
  if (s.mains > 0) s.mains += dt;
  advance(s, dt);
  s.maxG = Math.max(s.maxG, s.g);
  s.maxHeat = Math.max(s.maxHeat, s.heat);
  s.heatLoad += s.heat * dt;
  s.overG = s.g > limitG ? s.overG + dt : 0;
  if (!shielded && s.heat > 120_000) lose(s, 'burnup');
  else if (s.heat > HEAT_LIMIT) lose(s, 'burnup');
  else if (s.overG > 4) lose(s, 'overG');
  else if (s.altitude > 260_000 && s.gamma > 0) lose(s, 'skipOut');
  else if (s.altitude <= 0) {
    s.altitude = 0;
    if (s.speed <= 12) s.status = 'down';
    else lose(s, s.drogue > 0 ? 'impact' : 'noChute');
  }
}

/** First press opens drogues, second opens mains. Too early tears them. */
export function deployChute(s: EntryState, strength = 1): boolean {
  if (s.status !== 'flying') return false;
  if (s.drogue === 0) {
    if (s.altitude > DROGUE_TOP * strength) lose(s, 'chuteTorn');
    else s.drogue = 0.01;
    return true;
  }
  if (s.mains === 0) {
    if (s.speed > MAIN_SPEED * strength) lose(s, 'chuteTorn');
    else s.mains = 0.01;
    return true;
  }
  return false;
}
