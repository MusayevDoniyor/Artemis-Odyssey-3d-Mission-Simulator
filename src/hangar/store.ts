import { loadLivery } from './livery';
import { build, ENGINES, FIRST_DESIGN, LOADS, PAINTS, ROCKETS, TANKS, UPPER_TANKS, UPPERS, type Design, type RocketSpec } from '../sim/rocket/spec';

const KEY = 'artemisWorlds.design.v1';
/** How many choices each part of a design has. */
const LIMITS: Record<keyof Design, [number, number]> = {
  straps: [0, 6], engine: [0, ENGINES.length - 1], engines: [1, 9], tank: [0, TANKS.length - 1], upper: [0, UPPERS.length - 1],
  upperTank: [0, UPPER_TANKS.length - 1], load: [0, LOADS.length - 1], paint: [0, PAINTS.length - 1], stripe: [0, PAINTS.length - 1],
};
export function loadDesign(): Design {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Design | null;
    if (d && Object.entries(LIMITS).every(([k, [a, b]]) => Number.isInteger(d[k as keyof Design]) && d[k as keyof Design] >= a && d[k as keyof Design] <= b)) return d;
  } catch {
    // A damaged or blocked store gives the first design.
  }
  return { ...FIRST_DESIGN };
}
export function saveDesign(d: Design): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // The design still flies in this visit.
  }
}
/** A rocket by the name used in links; `own` is the player's design. */
export function rocketById(id: string | null): RocketSpec {
  return id === 'own' ? { ...build(loadDesign()), name: loadLivery('own').name || 'Your rocket' } : ROCKETS.find((r) => r.id === id) ?? ROCKETS[2];
}

const BEST = 'artemisWorlds.launch.v1';
const scores = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(BEST) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
};
/** Best score of a rocket, if it ever reached orbit. */
export const bestOf = (id: string): number | undefined => scores()[id];
export function keepBest(id: string, score: number): void {
  try {
    localStorage.setItem(BEST, JSON.stringify({ ...scores(), [id]: score }));
  } catch {
    // The game works without a record.
  }
}
