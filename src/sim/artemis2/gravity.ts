import { EARTH, MOON } from './constants';

/** Earth-centred state in the Earth-Moon plane: metres and metres per second. */
export interface Vec4 {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export function moonAngle(t: number): number {
  return MOON.phase0 + MOON.rate * t;
}
export function moonPosition(t: number): { x: number; y: number } {
  const a = moonAngle(t);
  return { x: MOON.distance * Math.cos(a), y: MOON.distance * Math.sin(a) };
}
export function moonVelocity(t: number): { x: number; y: number } {
  const a = moonAngle(t);
  const v = MOON.distance * MOON.rate;
  return { x: -v * Math.sin(a), y: v * Math.cos(a) };
}

/**
 * Restricted three-body acceleration in an Earth-centred frame: Earth and Moon pull on the
 * spacecraft, and the last term accounts for Earth itself being accelerated by the Moon.
 */
export function gravity(x: number, y: number, t: number): [number, number] {
  const m = moonPosition(t);
  const r3 = Math.pow(x * x + y * y, 1.5);
  const dx = x - m.x;
  const dy = y - m.y;
  const d3 = Math.pow(dx * dx + dy * dy, 1.5);
  const D3 = MOON.distance ** 3;
  return [
    (-EARTH.mu * x) / r3 - (MOON.mu * dx) / d3 - (MOON.mu * m.x) / D3,
    (-EARTH.mu * y) / r3 - (MOON.mu * dy) / d3 - (MOON.mu * m.y) / D3,
  ];
}

export type Thrust = (s: Vec4, t: number) => [number, number];

export function rk4(s: Vec4, t: number, h: number, thrust?: Thrust): Vec4 {
  const f = (p: Vec4, at: number) => {
    const [ax, ay] = gravity(p.x, p.y, at);
    if (!thrust) return [p.vx, p.vy, ax, ay];
    const [tx, ty] = thrust(p, at);
    return [p.vx, p.vy, ax + tx, ay + ty];
  };
  const add = (k: number[], c: number): Vec4 => ({
    x: s.x + k[0] * c, y: s.y + k[1] * c, vx: s.vx + k[2] * c, vy: s.vy + k[3] * c,
  });
  const a = f(s, t);
  const b = f(add(a, h / 2), t + h / 2);
  const c = f(add(b, h / 2), t + h / 2);
  const d = f(add(c, h), t + h);
  const w = (i: number) => ((a[i] + 2 * b[i] + 2 * c[i] + d[i]) * h) / 6;
  return { x: s.x + w(0), y: s.y + w(1), vx: s.vx + w(2), vy: s.vy + w(3) };
}

/** Step size that resolves whichever body dominates locally. */
export function stepSize(s: Vec4, t: number): number {
  const m = moonPosition(t);
  const r = Math.hypot(s.x, s.y);
  const d = Math.hypot(s.x - m.x, s.y - m.y);
  return 0.03 * Math.min(Math.sqrt(r ** 3 / EARTH.mu), Math.sqrt(d ** 3 / MOON.mu));
}

/** Two-body orbit about Earth. Altitudes are above the mean surface; apogee is Infinity on escape. */
export function elements(x: number, y: number, vx: number, vy: number) {
  const r = Math.hypot(x, y);
  const v2 = vx * vx + vy * vy;
  const h = x * vy - y * vx;
  const energy = v2 / 2 - EARTH.mu / r;
  const e = Math.sqrt(Math.max(0, 1 + (2 * energy * h * h) / EARTH.mu ** 2));
  const p = (h * h) / EARTH.mu;
  const a = -EARTH.mu / (2 * energy);
  return {
    e,
    a,
    energy,
    period: energy < 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / EARTH.mu) : Infinity,
    perigee: p / (1 + e) - EARTH.radius,
    apogee: energy < 0 ? a * (1 + e) - EARTH.radius : Infinity,
  };
}

/** Seconds until the next apsis on the current two-body orbit. */
export function timeToApsis(s: Vec4, which: 'perigee' | 'apogee'): number {
  const el = elements(s.x, s.y, s.vx, s.vy);
  if (!Number.isFinite(el.period)) return Infinity;
  const r = Math.hypot(s.x, s.y);
  const cosE = Math.min(1, Math.max(-1, (1 - r / el.a) / Math.max(1e-9, el.e)));
  let E = Math.acos(cosE);
  if (s.x * s.vx + s.y * s.vy < 0) E = 2 * Math.PI - E;
  const M = E - el.e * Math.sin(E);
  const target = which === 'perigee' ? 2 * Math.PI : M < Math.PI ? Math.PI : 3 * Math.PI;
  return ((target - M) / (2 * Math.PI)) * el.period;
}
