/** Rockets as numbers: what they weigh, how hard they push, and how much speed that buys. */
export const G0 = 9.80665;

export type Fuel = 'kerosene' | 'hydrogen' | 'methane' | 'solid';
export interface Stage {
  name: string;
  /** Diameter and length, metres. */
  d: number;
  h: number;
  /** Mass empty and mass of propellant, kg. */
  dry: number;
  prop: number;
  /** Thrust of all engines in vacuum and at sea level, N. Upper stages never fire at sea level. */
  thrust: number;
  sea: number;
  /** Specific impulse in vacuum, s. */
  isp: number;
  engines: number;
  /** Radius of one engine bell, metres. */
  bell: number;
  /** Lowest throttle the engines run at. */
  low: number;
  fuel: Fuel;
}
export interface Strap extends Omit<Stage, 'low'> {
  count: number;
}
export type Load = 'fairing' | 'capsule' | 'orion' | 'apollo' | 'none';
export interface RocketSpec {
  id: string;
  name: string;
  maker: string;
  straps: Strap | null;
  stages: Stage[];
  load: { name: string; kind: Load; mass: number; d: number; h: number };
  /** Tower or cover thrown away once the air is thin, kg. */
  shed: number;
  /** Body colours from the bottom stage up, then the boosters. */
  paint: number[];
  about: string;
  /** The core saves its fuel at low throttle until the boosters are gone. */
  saves?: boolean;
  /** The makers publish few numbers, so these are estimates. */
  rough?: boolean;
}

const t = 1000;
const kN = 1000;
/** Rounded public figures. */
export const ROCKETS: RocketSpec[] = [
  {
    id: 'sls', name: 'SLS Block 1', maker: 'NASA', about: 'Sent Orion around the Moon. Hydrogen core, two solid boosters.',
    straps: { name: 'Solid boosters', count: 2, d: 3.7, h: 54, dry: 98 * t, prop: 628 * t, thrust: 14_600 * kN, sea: 13_300 * kN, isp: 269, engines: 1, bell: 1.9, fuel: 'solid' },
    stages: [
      { name: 'Core stage', d: 8.4, h: 64.6, dry: 100 * t, prop: 987 * t, thrust: 9_116 * kN, sea: 7_440 * kN, isp: 452, engines: 4, bell: 1.2, low: 0.61, fuel: 'hydrogen' },
      { name: 'Upper stage', d: 5.1, h: 13.7, dry: 3.7 * t, prop: 28.6 * t, thrust: 110 * kN, sea: 0, isp: 465, engines: 1, bell: 1.07, low: 1, fuel: 'hydrogen' },
    ],
    load: { name: 'Orion', kind: 'orion', mass: 26.5 * t, d: 5, h: 19.7 }, shed: 7.7 * t, paint: [0xc2682c, 0xc2682c, 0xe9e8e3],
  },
  {
    id: 'saturn', name: 'Saturn V', maker: 'NASA', about: 'Took people to the Moon from 1968 to 1972. Three stages, eleven big engines.',
    straps: null,
    stages: [
      { name: 'First stage S-IC', d: 10.1, h: 42, dry: 137 * t, prop: 2_150 * t, thrust: 38_700 * kN, sea: 33_400 * kN, isp: 304, engines: 5, bell: 1.85, low: 0.8, fuel: 'kerosene' },
      { name: 'Second stage S-II', d: 10.1, h: 24.9, dry: 40 * t, prop: 450 * t, thrust: 5_140 * kN, sea: 0, isp: 421, engines: 5, bell: 1, low: 1, fuel: 'hydrogen' },
      { name: 'Third stage S-IVB', d: 6.6, h: 17.8, dry: 13.5 * t, prop: 107 * t, thrust: 1_030 * kN, sea: 0, isp: 421, engines: 1, bell: 1, low: 1, fuel: 'hydrogen' },
    ],
    load: { name: 'Apollo and lunar lander', kind: 'apollo', mass: 46 * t, d: 6.6, h: 25.9 }, shed: 4 * t, paint: [0xefeee9, 0xefeee9, 0xefeee9],
  },
  {
    id: 'falcon', name: 'Falcon 9', maker: 'SpaceX', about: 'Flies more often than any other rocket. Its first stage comes back and lands.',
    straps: null,
    stages: [
      { name: 'First stage', d: 3.7, h: 42, dry: 25.6 * t, prop: 396 * t, thrust: 8_227 * kN, sea: 7_607 * kN, isp: 311, engines: 9, bell: 0.46, low: 0.57, fuel: 'kerosene' },
      { name: 'Second stage', d: 3.7, h: 13.8, dry: 4 * t, prop: 92.7 * t, thrust: 981 * kN, sea: 0, isp: 348, engines: 1, bell: 1.55, low: 0.39, fuel: 'kerosene' },
    ],
    load: { name: 'Crew Dragon', kind: 'capsule', mass: 12.5 * t, d: 4, h: 8.1 }, shed: 0, paint: [0xf2f1ed, 0xf2f1ed],
  },
  {
    id: 'heavy', name: 'Falcon Heavy', maker: 'SpaceX', about: 'Three Falcon 9 first stages side by side, 27 engines at once. The two outer ones fly back and land.',
    straps: { name: 'Side boosters', count: 2, d: 3.7, h: 45, dry: 25.6 * t, prop: 411 * t, thrust: 8_227 * kN, sea: 7_607 * kN, isp: 311, engines: 9, bell: 0.46, fuel: 'kerosene' },
    stages: [
      { name: 'Center core', d: 3.7, h: 42, dry: 25.6 * t, prop: 411 * t, thrust: 8_227 * kN, sea: 7_607 * kN, isp: 311, engines: 9, bell: 0.46, low: 0.57, fuel: 'kerosene' },
      { name: 'Second stage', d: 3.7, h: 13.8, dry: 4 * t, prop: 92.7 * t, thrust: 981 * kN, sea: 0, isp: 348, engines: 1, bell: 1.55, low: 0.39, fuel: 'kerosene' },
    ],
    load: { name: 'GOES-U weather satellite', kind: 'fairing', mass: 5 * t, d: 5.2, h: 13.1 }, shed: 1.9 * t, paint: [0xf2f1ed, 0xf2f1ed, 0xf2f1ed], saves: true,
  },
  {
    id: 'soyuz', name: 'Soyuz 2', maker: 'Roscosmos', about: 'Its basic layout has flown since 1957: four tapered boosters around a core.',
    straps: { name: 'Side boosters', count: 4, d: 2.7, h: 19.6, dry: 3.8 * t, prop: 39.2 * t, thrust: 1_021 * kN, sea: 838 * kN, isp: 320, engines: 4, bell: 0.36, fuel: 'kerosene' },
    stages: [
      { name: 'Core stage', d: 2.95, h: 27.1, dry: 6.5 * t, prop: 90.1 * t, thrust: 990 * kN, sea: 792 * kN, isp: 321, engines: 4, bell: 0.36, low: 1, fuel: 'kerosene' },
      { name: 'Third stage', d: 2.66, h: 6.7, dry: 2.4 * t, prop: 25.4 * t, thrust: 298 * kN, sea: 0, isp: 359, engines: 4, bell: 0.33, low: 1, fuel: 'kerosene' },
    ],
    load: { name: 'Soyuz spacecraft', kind: 'fairing', mass: 7.2 * t, d: 3, h: 12 }, shed: 2 * t, paint: [0x74807a, 0xd9d8d2, 0x74807a],
  },
  {
    id: 'ariane', name: 'Ariane 64', maker: 'ArianeGroup', about: 'Europe’s largest rocket. Four solid boosters lift it, one hydrogen engine carries it on.',
    straps: { name: 'Solid boosters', count: 4, d: 3.4, h: 22, dry: 11 * t, prop: 142 * t, thrust: 3_500 * kN, sea: 3_100 * kN, isp: 279, engines: 1, bell: 1.1, fuel: 'solid' },
    stages: [
      { name: 'Core stage', d: 5.4, h: 32, dry: 23 * t, prop: 154 * t, thrust: 1_370 * kN, sea: 960 * kN, isp: 431, engines: 1, bell: 1.25, low: 1, fuel: 'hydrogen' },
      { name: 'Upper stage', d: 5.4, h: 10, dry: 6 * t, prop: 31 * t, thrust: 180 * kN, sea: 0, isp: 457, engines: 1, bell: 1.1, low: 1, fuel: 'hydrogen' },
    ],
    load: { name: '32 internet satellites', kind: 'fairing', mass: 18 * t, d: 5.4, h: 20 }, shed: 2.6 * t, paint: [0xe4dac4, 0xefeee9, 0xefeee9],
  },
  {
    id: 'longmarch', name: 'Long March 5', maker: 'CALT', about: 'China’s heavy rocket. It sent Chang’e 5 to the Moon and Tianwen-1 to Mars.',
    straps: { name: 'Side boosters', count: 4, d: 3.35, h: 27.6, dry: 13.8 * t, prop: 142.8 * t, thrust: 2_680 * kN, sea: 2_400 * kN, isp: 335, engines: 2, bell: 0.7, fuel: 'kerosene' },
    stages: [
      { name: 'Core stage', d: 5, h: 33.2, dry: 21.6 * t, prop: 165.3 * t, thrust: 1_399 * kN, sea: 1_019 * kN, isp: 426, engines: 2, bell: 0.73, low: 1, fuel: 'hydrogen' },
      { name: 'Second stage', d: 5, h: 11.5, dry: 6.9 * t, prop: 29.1 * t, thrust: 177 * kN, sea: 0, isp: 442, engines: 2, bell: 0.65, low: 1, fuel: 'hydrogen' },
    ],
    load: { name: 'Chang’e 5 Moon probe', kind: 'fairing', mass: 8.2 * t, d: 5.2, h: 12.3 }, shed: 2.4 * t, paint: [0xf0efeb, 0xf0efeb, 0xf0efeb],
  },
  {
    id: 'glenn', name: 'New Glenn', maker: 'Blue Origin', about: 'Named after John Glenn, the first American in orbit. Its first stage lands on a ship at sea.',
    straps: null,
    stages: [
      { name: 'First stage', d: 7, h: 57.5, dry: 100 * t, prop: 1_100 * t, thrust: 18_500 * kN, sea: 17_100 * kN, isp: 340, engines: 7, bell: 0.95, low: 0.4, fuel: 'methane' },
      { name: 'Second stage', d: 7, h: 18.6, dry: 17 * t, prop: 175 * t, thrust: 1_423 * kN, sea: 0, isp: 445, engines: 2, bell: 1.25, low: 0.6, fuel: 'hydrogen' },
    ],
    load: { name: 'Cargo Moon lander', kind: 'fairing', mass: 21 * t, d: 7, h: 21.9 }, shed: 5 * t, paint: [0xf0f1f2, 0xf0f1f2], rough: true,
  },
  {
    id: 'starship', name: 'Starship', maker: 'SpaceX', about: 'The most powerful rocket ever flown. Steel, methane, and meant to be used again.',
    straps: null,
    stages: [
      { name: 'Super Heavy booster', d: 9, h: 71, dry: 275 * t, prop: 3_400 * t, thrust: 80_000 * kN, sea: 74_000 * kN, isp: 347, engines: 33, bell: 0.65, low: 0.4, fuel: 'methane' },
      { name: 'Ship', d: 9, h: 38, dry: 140 * t, prop: 1_500 * t, thrust: 14_700 * kN, sea: 0, isp: 363, engines: 6, bell: 1.1, low: 0.4, fuel: 'methane' },
    ],
    load: { name: 'Cargo inside the nose', kind: 'none', mass: 100 * t, d: 9, h: 14 }, shed: 0, paint: [0xaab0b6, 0xaab0b6], rough: true,
  },
];

// ------------------------------------------------------------ build your own

export interface Engine {
  id: string;
  name: string;
  thrust: number;
  sea: number;
  isp: number;
  bell: number;
  low: number;
  mass: number;
  fuel: Fuel;
}
export const ENGINES: Engine[] = [
  { id: 'k', name: 'Kerosene', thrust: 914 * kN, sea: 845 * kN, isp: 311, bell: 0.46, low: 0.57, mass: 600, fuel: 'kerosene' },
  { id: 'm', name: 'Methane', thrust: 2_420 * kN, sea: 2_240 * kN, isp: 347, bell: 0.65, low: 0.4, mass: 1_700, fuel: 'methane' },
  { id: 'h', name: 'Hydrogen', thrust: 2_279 * kN, sea: 1_860 * kN, isp: 452, bell: 1.2, low: 0.61, mass: 3_500, fuel: 'hydrogen' },
];
export const UPPERS: Engine[] = [
  { id: 'k', name: 'Kerosene', thrust: 981 * kN, sea: 0, isp: 348, bell: 1.4, low: 0.4, mass: 600, fuel: 'kerosene' },
  { id: 'm', name: 'Methane', thrust: 2_450 * kN, sea: 0, isp: 363, bell: 1.15, low: 0.4, mass: 1_700, fuel: 'methane' },
  { id: 'h', name: 'Hydrogen', thrust: 1_030 * kN, sea: 0, isp: 448, bell: 1, low: 0.6, mass: 1_800, fuel: 'hydrogen' },
];
export const LOADS: Array<{ name: string; kind: Load; mass: number; d: number; h: number }> = [
  { name: 'Small satellite', kind: 'fairing', mass: 2 * t, d: 3.6, h: 8 },
  { name: 'Crew capsule', kind: 'capsule', mass: 12.5 * t, d: 4, h: 8.1 },
  { name: 'Station module', kind: 'fairing', mass: 20 * t, d: 5.2, h: 15 },
  { name: 'Moon ship', kind: 'orion', mass: 26.5 * t, d: 5, h: 19.7 },
];
export const TANKS = [100, 200, 400, 700, 1_000, 1_500];
export const UPPER_TANKS = [15, 30, 60, 100, 200];
export const PAINTS = [0xefeee9, 0xc2682c, 0x2b2e33, 0x9aa1a8, 0x2f5f9e, 0xa8322a];

/** Choices of the builder: each number is a place in the list above it. */
export interface Design {
  straps: number;
  engine: number;
  engines: number;
  tank: number;
  upper: number;
  upperTank: number;
  load: number;
  paint: number;
  stripe: number;
}
export const FIRST_DESIGN: Design = { straps: 0, engine: 0, engines: 9, tank: 2, upper: 0, upperTank: 3, load: 1, paint: 0, stripe: 1 };

/** Kilograms of propellant in a cubic metre of tank. Hydrogen is light, so its tanks are huge. */
const DENSITY: Record<Fuel, number> = { kerosene: 1_020, methane: 830, hydrogen: 360, solid: 1_750 };
/** Tank and structure weight per kilogram of propellant. */
const SHELL: Record<Fuel, number> = { kerosene: 0.05, methane: 0.055, hydrogen: 0.085, solid: 0.13 };
const length = (prop: number, d: number, fuel: Fuel) => prop / DENSITY[fuel] / (Math.PI * (d / 2) ** 2);
/** A stage's engines must fit under it. */
const fits = (engines: number, bell: number) => 2 * bell * (engines === 1 ? 1 : engines < 5 ? 2.3 : engines < 6 ? 2.6 : engines < 8 ? 3.1 : 3.4);

export function build(design: Design): RocketSpec {
  const e = ENGINES[design.engine];
  const u = UPPERS[design.upper];
  const load = LOADS[design.load];
  const prop = TANKS[design.tank] * t;
  const upperProp = UPPER_TANKS[design.upperTank] * t;
  const d = Math.max(fits(design.engines, e.bell), Math.cbrt((prop / DENSITY[e.fuel]) * 0.13), 2.6);
  const ud = Math.min(d, Math.max(2 * u.bell + 0.3, Math.cbrt((upperProp / DENSITY[u.fuel]) * 0.4), Math.min(load.d, d)));
  return {
    id: 'own', name: 'Your rocket', maker: 'You', about: 'Built in this hangar.',
    straps: design.straps ? { name: 'Solid boosters', count: design.straps, d: 1.6, h: 20, dry: 5.3 * t, prop: 44 * t, thrust: 1_660 * kN, sea: 1_470 * kN, isp: 279, engines: 1, bell: 0.65, fuel: 'solid' } : null,
    stages: [
      { name: 'First stage', d, h: length(prop, d, e.fuel) + 5, dry: prop * SHELL[e.fuel] + e.mass * design.engines + 1_000, prop, thrust: e.thrust * design.engines, sea: e.sea * design.engines, isp: e.isp, engines: design.engines, bell: e.bell, low: e.low, fuel: e.fuel },
      { name: 'Second stage', d: ud, h: length(upperProp, ud, u.fuel) + 2.5, dry: upperProp * SHELL[u.fuel] * 0.9 + u.mass + 400, prop: upperProp, thrust: u.thrust, sea: 0, isp: u.isp, engines: 1, bell: u.bell, low: u.low, fuel: u.fuel },
    ],
    load, shed: load.kind === 'fairing' ? 1_500 + load.h * 100 : load.kind === 'orion' ? 7_700 : 0,
    paint: [PAINTS[design.paint], PAINTS[design.paint], PAINTS[design.stripe]],
  };
}

// ------------------------------------------------------------ what the numbers promise

/** Mass from a stage upward, everything full. */
export function massAbove(r: RocketSpec, from: number): number {
  return r.stages.slice(from).reduce((s, x) => s + x.dry + x.prop, 0) + r.load.mass + r.shed;
}
export function liftoffMass(r: RocketSpec): number {
  return massAbove(r, 0) + (r.straps ? r.straps.count * (r.straps.dry + r.straps.prop) : 0);
}
/** Push divided by weight at liftoff. Below 1 the rocket stays on the pad. */
export function thrustToWeight(r: RocketSpec): number {
  return (r.stages[0].sea + (r.straps ? r.straps.count * r.straps.sea : 0)) / (liftoffMass(r) * G0);
}
/** Push of a solid booster with this share of its propellant left. The grain is cast so that the push fades at the end. */
export const fade = (left: number) => Math.min(1, 0.4 + 2 * left);
/** Seconds a booster burns. The fade makes a solid one last longer than its full push would. */
export function burnTime(b: Strap): number {
  return ((b.prop * b.isp * G0) / b.thrust) * (b.fuel === 'solid' ? 0.7 + Math.log(1 / 0.4) / 2 : 1);
}
/** Speed the rocket could gain in empty space, m/s, by the rocket equation. */
export function deltaV(r: RocketSpec): number {
  let sum = 0;
  const first = r.stages[0];
  let left = first.prop;
  if (r.straps) {
    const { straps: b } = r;
    // While the boosters burn the core burns too, so the two exhausts are averaged by flow.
    const flow = (b.prop * b.count) / burnTime(b);
    const share = r.saves ? first.low : 1;
    const core = (first.thrust * share) / (first.isp * G0);
    const time = Math.min(burnTime(b), first.prop / core);
    const start = liftoffMass(r);
    const used = (flow + core) * time;
    sum += ((flow * b.isp * G0 + first.thrust * share) / (flow + core)) * Math.log(start / (start - used));
    left -= core * time;
  }
  r.stages.forEach((s, i) => {
    const full = massAbove(r, i) - (i === 0 ? s.prop - left : 0) - (i > 0 ? r.shed : 0);
    sum += s.isp * G0 * Math.log(full / (full - (i === 0 ? left : s.prop)));
  });
  return sum;
}
export const heightOf = (r: RocketSpec) => r.stages.reduce((s, x) => s + x.h, 0) + r.load.h;
