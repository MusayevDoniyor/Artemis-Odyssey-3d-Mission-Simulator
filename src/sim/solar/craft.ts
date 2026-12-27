/** Spacecraft that are out there now. Same axes and units as the worlds. */
import { AU_KM, BODIES, placeOf, type BodyId, type Place, type Vec } from './system';
import { VOYAGER_1, VOYAGER_2, type Knot } from './voyager';

export type CraftId = 'tdrs' | 'webb' | 'voyager1' | 'voyager2';
/** Anything the map can go to. */
export type StopId = BodyId | CraftId;
export const CRAFT: CraftId[] = ['tdrs', 'webb', 'voyager1', 'voyager2'];
export const STOPS: StopId[] = [...BODIES, ...CRAFT];
export const isCraft = (id: StopId): id is CraftId => (CRAFT as StopId[]).includes(id);
const DAY = 86_400_000;

/** First day each one is in its place. The first of the TDRS satellites stands for all of them. */
export const SINCE: Record<CraftId, number> = {
  tdrs: Date.UTC(1983, 3, 5), webb: Date.UTC(2022, 0, 24), voyager1: VOYAGER_1[0][0] * DAY, voyager2: VOYAGER_2[0][0] * DAY,
};
/** Radius of the orbit in which a satellite keeps up with the turning Earth, km. */
export const TDRS_ORBIT = 42_164;
const TDRS_SPEED = 3.07;

/** Cubic curve through the two rows around a day. */
function along(knots: Knot[], day: number): Place {
  const i = Math.max(1, knots.findIndex((k) => k[0] >= day));
  const last = knots[knots.length - 1];
  const [a, b] = day >= last[0] ? [knots[knots.length - 2], last] : [knots[i - 1], knots[i]];
  const h = b[0] - a[0];
  const s = Math.min(1, Math.max(0, (day - a[0]) / h));
  const axis = (n: 1 | 2 | 3) => {
    const [p, q, v, w] = [a[n], b[n], (a[n + 3] / 1000) * h, (b[n + 3] / 1000) * h];
    return {
      at: (2 * s ** 3 - 3 * s ** 2 + 1) * p + (s ** 3 - 2 * s ** 2 + s) * v + (3 * s ** 2 - 2 * s ** 3) * q + (s ** 3 - s ** 2) * w,
      speed: ((6 * s ** 2 - 6 * s) * (p - q) + (3 * s ** 2 - 4 * s + 1) * v + (3 * s ** 2 - 2 * s) * w) / h,
    };
  };
  const [x, y, z] = [axis(1), axis(2), axis(3)];
  return { at: [x.at, y.at, z.at], speed: (Math.hypot(x.speed, y.speed, z.speed) * AU_KM) / 86_400 };
}

/**
 * Webb from Earth, in km: a wide loop once in 180 days around the point where the Sun and Earth together
 * hold it in step with Earth. Fitted to JPL Horizons for 2022 to 2027: usually
 * within 120,000 km, but 280,000 km off in its first weeks there.
 */
export function webbFromEarth(time: number): { out: number; ahead: number; north: number } {
  const a = (time / DAY / 180) * Math.PI * 2;
  const wave = (mean: number, c: number, s: number) => mean + c * Math.cos(a) + s * Math.sin(a);
  return { out: wave(1_398_000, -239_000, -73_600), ahead: wave(0, -245_400, 742_400), north: wave(-71_400, 326_800, 140_300) };
}

export function whereIs(id: StopId, time: number): Place {
  if (id === 'voyager1' || id === 'voyager2') return along(id === 'voyager1' ? VOYAGER_1 : VOYAGER_2, time / DAY);
  if (!isCraft(id)) return placeOf(id, time);
  const earth = placeOf('earth', time);
  if (id === 'tdrs') return { at: earth.at, speed: TDRS_SPEED };
  const [x, , z] = earth.at;
  const r = Math.hypot(x, z);
  const { out, ahead, north } = webbFromEarth(time);
  // +z is south of +x on the map, so moving ahead along the orbit turns from x toward -z.
  const at: Vec = [x + (out * x + ahead * z) / r / AU_KM, earth.at[1] + north / AU_KM, z + (out * z - ahead * x) / r / AU_KM];
  return { at, speed: earth.speed * (1 + out / AU_KM / r) };
}

/** Points on the way of a Voyager from its launch on, close together while it was near the planets. */
export function trail(id: 'voyager1' | 'voyager2', until: number): Array<{ time: number; at: Vec }> {
  const points = [];
  for (let t = SINCE[id]; t < until; t += (t < SINCE[id] + 4_600 * DAY ? 20 : 400) * DAY) points.push({ time: t, at: whereIs(id, t).at });
  return points;
}
