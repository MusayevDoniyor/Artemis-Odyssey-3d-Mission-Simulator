/**
 * The worlds you can visit. Mass, radius, air and distances follow NASA's planetary fact sheets
 * (nssdc.gsfc.nasa.gov/planetary/factsheet). SI units; distances from the Sun in astronomical units.
 */
import { MOON } from '../artemis2/constants';

export type WorldId = 'moon' | 'mars' | 'mercury' | 'venus' | 'ceres' | 'pluto';

export interface Air {
  /** Density at the reference level, kg/m³, and the height over which it falls by a factor of e, m. */
  density: number;
  scale: number;
  /** Speed of sound near the ground, m/s. */
  sound: number;
}
export interface World {
  id: WorldId;
  name: string;
  mu: number;
  radius: number;
  air: Air | null;
  /** Mean distance from the Sun. */
  sunAu: number;
}

export const WORLDS: Record<WorldId, World> = {
  moon: { id: 'moon', name: 'Moon', mu: MOON.mu, radius: MOON.radius, air: null, sunAu: 1 },
  mars: { id: 'mars', name: 'Mars', mu: 4.2828e13, radius: 3_389_500, air: { density: 0.02, scale: 11_100, sound: 240 }, sunAu: 1.524 },
  mercury: { id: 'mercury', name: 'Mercury', mu: 2.2032e13, radius: 2_439_700, air: null, sunAu: 0.387 },
  venus: { id: 'venus', name: 'Venus', mu: 3.24859e14, radius: 6_051_800, air: { density: 65, scale: 15_900, sound: 410 }, sunAu: 0.723 },
  ceres: { id: 'ceres', name: 'Ceres', mu: 6.263e10, radius: 469_700, air: null, sunAu: 2.77 },
  // Pluto's air is a hundred thousand times thinner than ours: enough for a blue haze, not for a parachute.
  pluto: { id: 'pluto', name: 'Pluto', mu: 8.696e11, radius: 1_188_000, air: null, sunAu: 39.48 },
};
export const gravityOf = (w: World): number => w.mu / w.radius ** 2;
export const densityAt = (w: World, altitude: number): number => (w.air ? w.air.density * Math.exp(-altitude / w.air.scale) : 0);

const SUN_MU = 1.32712e20;
const AU = 1.495979e11;
/** Hohmann transfer between circular orbits: the cheapest simple trip. Days, and Δv after leaving Earth's pull, m/s. */
export function tripFromEarth(w: World): { days: number; dv: number } {
  if (w.id === 'moon') return { days: 4, dv: 0 };
  const a = AU;
  const b = w.sunAu * AU;
  const t = (a + b) / 2;
  const leave = Math.abs(Math.sqrt(SUN_MU * (2 / a - 1 / t)) - Math.sqrt(SUN_MU / a));
  const arrive = Math.abs(Math.sqrt(SUN_MU / b) - Math.sqrt(SUN_MU * (2 / b - 1 / t)));
  return { days: (Math.PI * Math.sqrt(t ** 3 / SUN_MU)) / 86_400, dv: leave + arrive };
}
