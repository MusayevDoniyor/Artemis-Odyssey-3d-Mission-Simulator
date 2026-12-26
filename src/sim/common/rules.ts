/**
 * How much a craft forgives. Only the limits change with the difficulty: gravity, air and engines are the same,
 * and points are always counted against the normal limits, so scores can be compared.
 */
export type Level = 'easy' | 'normal' | 'hard';
export interface Rules {
  /** Landing legs: fastest touchdown and drift, m/s, and the steepest ground and lean, degrees. */
  touchdown: { vertical: number; horizontal: number; slope: number; tilt: number };
  /** Propellant used near the ground, against what the engines really need. */
  burn: number;
  /** What the docking ring can catch, m/s and m, and the speed that breaks the craft. */
  dock: { slow: number; fast: number; offset: number; crash: number };
  /** Strength of a rocket against the wind, and seconds it bears too much thrust, against normal. */
  hull: number;
  /** Heaviest braking a crew bears in the air, g. */
  entryG: number;
  /** Strength of the capsule's parachutes, against normal. */
  chutes: number;
  /** Fastest opening of the parachute on Mars, in units of the speed of sound. */
  mach: number;
  /** Strength of a probe that falls into a giant planet, against normal. */
  probe: number;
}
export const RULES: Record<Level, Rules> = {
  easy: {
    touchdown: { vertical: 5, horizontal: 3, slope: 18, tilt: 25 }, burn: 0.6,
    dock: { slow: 0.02, fast: 0.25, offset: 0.3, crash: 0.8 }, hull: 1.6, entryG: 12, chutes: 1.25, mach: 2.6, probe: 1.25,
  },
  normal: {
    touchdown: { vertical: 3, horizontal: 1.5, slope: 12, tilt: 15 }, burn: 1,
    dock: { slow: 0.03, fast: 0.15, offset: 0.15, crash: 0.5 }, hull: 1, entryG: 10, chutes: 1, mach: 2.2, probe: 1,
  },
  hard: {
    touchdown: { vertical: 2, horizontal: 1, slope: 9, tilt: 10 }, burn: 1.25,
    dock: { slow: 0.04, fast: 0.12, offset: 0.1, crash: 0.35 }, hull: 0.85, entryG: 8.5, chutes: 0.85, mach: 2, probe: 0.9,
  },
};
