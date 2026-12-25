/** Flying the last few hundred metres: the guided landing ring, and flight by hand. */
import { clamp, DEG } from '../artemis2/constants';
import { footing } from '../lunar/ground';
import { command, fly, type Body, type LanderState, type Vec, type Vehicle } from '../lunar/lander';

/** Weak gravity or thick air leaves little sideways push at a small tilt, so there the craft may lean further. */
const leans = (body: Body) => body.g < 1 || (body.world.air?.density ?? 0) > 5;
const maxTilt = (body: Body) => (leans(body) ? 45 : 25) * DEG;
/** Sideways acceleration the landing guidance plans with, m/s². */
export const sidePush = (body: Body) => (leans(body) ? 0.85 : 0.43) * Math.min(body.g, 4);
/** Smallest slope the crew is happy with. */
export const FLAT = 6;

export interface Hand {
  x: number;
  z: number;
  rise: number;
}
/** Height of the legs above the ground they would rest on. */
export function clearanceOf(s: LanderState, body: Body, craft: Vehicle): number {
  const [x, z] = body.under(s.p);
  return body.altitude(s.p) - footing(body.ground, x, z, craft.legRadius).rest;
}
/** Tilts no further than the crew likes, then points and throttles. */
function obey(s: LanderState, body: Body, craft: Vehicle, accel: Vec, h: number, tilt = maxTilt(body)): void {
  const up = Math.max(0.22 * body.g, accel[1] + body.g);
  const side = Math.hypot(accel[0], accel[2]);
  const limit = up * Math.tan(tilt);
  if (side > limit) {
    accel[0] *= limit / side;
    accel[2] *= limit / side;
  }
  accel[1] = up - body.g;
  command(s, body, accel, h, craft);
  fly(s, body, h, craft);
}
/** Moves the ring as pushed and flies the craft to it. `cruise` holds a height above ground instead of landing. */
export function flyToRing(s: LanderState, body: Body, craft: Vehicle, ring: [number, number], hand: Hand, h: number, cruise: number | null = null): void {
  const [x, z] = body.under(s.p);
  const clearance = clearanceOf(s, body, craft);
  const reach = 10 + clearance * (cruise ? 0.3 : 0.12);
  ring[0] = clamp(ring[0] + hand.x * reach * h, x - 500, x + 900);
  ring[1] = clamp(ring[1] + hand.z * reach * h, z - (cruise ? 900 : 500), z + (cruise ? 900 : 500));
  const dx = ring[0] - x;
  const dz = ring[1] - z;
  const d = Math.hypot(dx, dz);
  const push = sidePush(body);
  const v = Math.min(d * 0.16, cruise ? 70 : 28, Math.sqrt(2 * push * d));
  const above = body.altitude(s.p) - footing(body.ground, ring[0], ring[1], craft.legRadius).rest;
  const height = Math.min(above, clearance);
  let sink: number;
  if (cruise) sink = clamp((height - cruise) * 0.25, -10, 10);
  else {
    // Come down as the ring gets close, and wait at 25 m until the craft is right over it.
    sink = clamp((height - Math.min(d * 0.3, 220)) * 0.14, -4, 9);
    if (d > 5 || Math.hypot(s.v[0], s.v[2]) > 1) sink = Math.min(sink, (height - 25) * 0.2);
    else sink = Math.max(sink, 1.1);
    sink = Math.min(sink, Math.max(1.1, height * 0.12), Math.max(1.1, Math.sqrt(0.9 * body.g * Math.max(0, height))));
  }
  obey(s, body, craft, [((d ? (dx / d) * v : 0) - s.v[0]) * 0.55, (-sink - s.v[1]) * 0.9, ((d ? (dz / d) * v : 0) - s.v[2]) * 0.55], h);
}
const handPush = (body: Body) => (leans(body) ? 1.2 : 0.78) * Math.min(body.g, 3.7);
/** Where a hand-flown craft comes to rest once the keys are let go. */
export function stopPoint(s: LanderState, body: Body): [number, number] {
  const [x, z] = body.under(s.p);
  const v = Math.hypot(s.v[0], s.v[2]);
  const t = 1.2 + v / (2 * handPush(body));
  return [x + s.v[0] * t, z + s.v[2] * t];
}
/** Keys ask for a sideways speed, slower near the ground. Letting go stops the drift: the computer tilts the craft as needed. */
export function flyByHand(s: LanderState, body: Body, craft: Vehicle, rate: number, hand: Hand, h: number): void {
  const push = handPush(body);
  const top = clamp(clearanceOf(s, body, craft) * 0.2, 2.5, 26);
  const toward = (want: number, now: number) => clamp((want * top - now) * 1.4, -push, push);
  obey(s, body, craft, [toward(hand.x, s.v[0]), (rate - s.v[1]) * 1.2, toward(hand.z, s.v[2])], h, 40 * DEG);
}
/** Cadet by hand: the computer picks a descent rate that suits the height; R and F ask for up or faster. */
export function easyRate(clearance: number, rise: number, cruise: number | null): number {
  if (cruise !== null) return clamp((cruise - clearance) * 0.25, -10, 10);
  return rise > 0 ? 3 : -clamp(clearance * 0.07, 1, 14) * (rise < 0 ? 1.5 : 1);
}
/** Nearest flat, roomy place around a point. */
export function flatSpot(body: Body, craft: Vehicle, [cx, cz]: [number, number], reach = 320): [number, number] | null {
  for (let r = 0; r <= reach; r += 8) {
    const n = Math.max(1, Math.round((2 * Math.PI * r) / 12));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (footing(body.ground, x, z, craft.legRadius).slope < FLAT - 2 && footing(body.ground, x, z, craft.legRadius * 2.1).slope < FLAT) return [x, z];
    }
  }
  return null;
}
