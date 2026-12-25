/** Where everything in the solar system is on a given day. Distances in AU unless a name says km; +y is north of Earth's orbit. */
import { computeBodyCartesianSI, sampleKeplerOrbitPointsSI } from '../../game/orbitalMechanics';
import { PLANETARY_CATALOG_SI, SI } from '../../game/planetaryCatalog';

export type Vec = [number, number, number];
export type BodyId = 'sun' | 'mercury' | 'venus' | 'earth' | 'moon' | 'mars' | 'ceres' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto' | 'halley';
export const BODIES: BodyId[] = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'ceres', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'halley'];
const J2000 = Date.UTC(2000, 0, 1, 12);
const YEAR = SI.JULIAN_YEAR_S * 1000;
/** The mean orbits drift from the real ones far from the year 2000. */
export const FIRST_DAY = Date.UTC(1900, 0, 1);
export const LAST_DAY = Date.UTC(2100, 0, 1);

export interface Place {
  at: Vec;
  /** km/s along its own path. */
  speed: number;
}
export function placeOf(id: BodyId, time: number): Place {
  if (id === 'sun') return { at: [0, 0, 0], speed: 0 };
  const { state: s } = computeBodyCartesianSI(id, (time - J2000) / YEAR);
  return { at: [s.xM / SI.AU_M, s.yM / SI.AU_M, s.zM / SI.AU_M], speed: Math.hypot(s.vxMs, s.vyMs, s.vzMs) / 1000 };
}
/** Closed path around the parent, evenly spaced in time. */
export const pathOf = (id: BodyId, steps: number): Vec[] =>
  sampleKeplerOrbitPointsSI(id, steps).map((p) => [p.xM / SI.AU_M, p.yM / SI.AU_M, p.zM / SI.AU_M]);
export const bodyOf = (id: BodyId) => PLANETARY_CATALOG_SI[id];
export const AU_KM = SI.AU_M / 1000;
export const between = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const LIGHT_MINUTES_PER_AU = SI.AU_M / 299_792_458 / 60;

/** Large moons on circular orbits. Distances and periods are real; where each one starts is not. */
export interface MoonSpec { name: string; parent: BodyId; km: number; days: number; radius: number; color: number }
export const MOONS: MoonSpec[] = [
  { name: 'Io', parent: 'jupiter', km: 421_800, days: 1.769, radius: 1821.6, color: 0xd8c46a },
  { name: 'Europa', parent: 'jupiter', km: 671_100, days: 3.551, radius: 1560.8, color: 0xcfc3ae },
  { name: 'Ganymede', parent: 'jupiter', km: 1_070_400, days: 7.155, radius: 2634.1, color: 0x8f867a },
  { name: 'Callisto', parent: 'jupiter', km: 1_882_700, days: 16.689, radius: 2410.3, color: 0x5f574f },
  { name: 'Titan', parent: 'saturn', km: 1_221_900, days: 15.945, radius: 2574.7, color: 0xd9a24f },
  { name: 'Triton', parent: 'neptune', km: 354_800, days: -5.877, radius: 1353.4, color: 0xc9bdb8 },
];
