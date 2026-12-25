import type { WorldId } from '../sim/world/worlds';

export interface Look {
  /** Colour of the ground, linear, at full light. */
  soil: [number, number, number];
  /** Strength of the powder-like glow of airless soil, 0 to 1. */
  powder: number;
  /** Sky at the horizon and overhead, linear; null where there is no air to scatter light. */
  sky: { low: [number, number, number]; high: [number, number, number]; glow: [number, number, number] } | null;
  /** Distance at which the air hides two thirds of the view, m. */
  haze: number;
  /** Picture of the whole world, longitude −180 to 180. */
  map: string;
  /** Light in the shadows. */
  fill: number;
  /** Share of the sunlight that arrives in a straight line and casts shadows. */
  direct: number;
}

export const LOOKS: Record<WorldId, Look> = {
  moon: { soil: [1, 0.965, 0.915], powder: 1, sky: null, haze: 0, map: '/assets/planets/moon.jpg', fill: 0.013, direct: 1 },
  mercury: { soil: [0.98, 0.9, 0.82], powder: 1, sky: null, haze: 0, map: '/assets/worlds/mercury.jpg', fill: 0.012, direct: 1 },
  ceres: { soil: [0.7, 0.69, 0.68], powder: 1, sky: null, haze: 0, map: '/assets/worlds/ceres.jpg', fill: 0.013, direct: 1 },
  pluto: { soil: [1.02, 0.86, 0.68], powder: 0.6, sky: null, haze: 0, map: '/assets/worlds/pluto.jpg', fill: 0.02, direct: 1 },
  // Dust turns the Martian day sky butterscotch and the sky around the Sun blue.
  mars: { soil: [0.95, 0.47, 0.25], powder: 0.25, sky: { low: [0.62, 0.4, 0.25], high: [0.3, 0.19, 0.12], glow: [0.5, 0.62, 0.8] }, haze: 26_000, map: '/assets/worlds/mars.jpg', fill: 0.12, direct: 1 },
  // Sunlight reaches the ground of Venus only as a dim orange glow, from every side at once.
  venus: { soil: [0.62, 0.36, 0.17], powder: 0, sky: { low: [0.4, 0.19, 0.05], high: [0.34, 0.17, 0.05], glow: [0.1, 0.05, 0.015] }, haze: 4_200, map: '/assets/worlds/venus.jpg', fill: 0.42, direct: 0.14 },
};
