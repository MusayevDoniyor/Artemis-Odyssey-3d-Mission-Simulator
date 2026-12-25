/** Physical constants and vehicle data for the Artemis II mission. SI units throughout. */
export const G0 = 9.80665;

export const EARTH = {
  mu: 3.986004418e14,
  radius: 6_371_000,
  /** Eastward surface speed at KSC (28.6° N). */
  spinAtPad: 409,
  /** Entry interface altitude used by NASA (400,000 ft). */
  entryInterface: 122_000,
};

export const MOON = {
  mu: 4.9028e12,
  radius: 1_737_400,
  distance: 384_400_000,
  /** Mean angular rate, rad/s (27.32 day sidereal month). */
  rate: (2 * Math.PI) / (27.321661 * 86_400),
  /** Position at liftoff. Chosen so the nominal timeline meets the Moon, as a real launch date is. */
  phase0: 2.021,
};

export const SLS = {
  srbProp: 2 * 628_000,
  srbDry: 2 * 98_000,
  srbIspVac: 269,
  srbBurn: 126,
  coreProp: 987_000,
  coreDry: 94_000,
  coreThrustVac: 4 * 2_279_000,
  coreThrustSl: 4 * 1_860_000,
  coreIspVac: 452.3,
  /** RS-25 throttles between 67% and 109% rated power; 1 here is 109%. */
  minThrottle: 0.61,
  adapters: 5_900,
  las: 7_700,
  area: 2 * 10.8 + 55.4,
  coreArea: 55.4,
  /** Structural limit on dynamic pressure x angle of attack. */
  maxQAlpha: 200_000,
  /** Wider margin for the Cadet level: the same physics, a more forgiving structure. */
  cadetQAlpha: 360_000,
  maxG: 5,
};

export const ICPS = { dry: 3_500, prop: 28_600, thrust: 110_100, isp: 462 };

export const ORION = {
  crewModule: 10_400,
  serviceDry: 6_900,
  prop: 8_600,
  mainThrust: 26_700,
  mainIsp: 316,
  auxThrust: 8 * 490,
  auxIsp: 309,
  /** Burns below this Δv use the eight auxiliary engines. */
  auxBelow: 15,
};

/** Core-stage cutoff orbit: high apogee, perigee still inside the atmosphere. */
export const INSERTION = { apogee: 2_200_000, perigee: 27_000, altitude: 160_000 };

const DENSITY: ReadonlyArray<readonly [number, number]> = [
  [0, 1.225], [5, 0.7364], [10, 0.4135], [15, 0.1948], [20, 0.08891], [25, 0.04008],
  [30, 0.01841], [35, 8.463e-3], [40, 3.996e-3], [45, 1.966e-3], [50, 1.027e-3],
  [55, 5.681e-4], [60, 3.097e-4], [65, 1.632e-4], [70, 8.283e-5], [75, 3.992e-5],
  [80, 1.846e-5], [85, 8.22e-6], [90, 3.416e-6], [95, 1.39e-6], [100, 5.604e-7],
  [110, 9.708e-8], [120, 2.222e-8], [130, 8.15e-9], [150, 2.07e-9],
];

/** US Standard Atmosphere 1976 density, log-interpolated. */
export function airDensity(altitude: number): number {
  const km = altitude / 1000;
  if (km <= 0) return DENSITY[0][1];
  if (km >= 150) return 0;
  let i = 1;
  while (DENSITY[i][0] < km) i++;
  const [h0, d0] = DENSITY[i - 1];
  const [h1, d1] = DENSITY[i];
  return d0 * Math.pow(d1 / d0, (km - h0) / (h1 - h0));
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const DEG = Math.PI / 180;
