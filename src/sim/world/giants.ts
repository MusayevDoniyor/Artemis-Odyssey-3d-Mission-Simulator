/**
 * A probe falling into a planet that has no ground. Atmospheres follow NASA's planetary fact sheets;
 * the probe is Galileo's, which entered Jupiter in 1995 and went silent at 22 bar.
 */
import { RULES, type Rules } from '../common/rules';
import { clamp, DEG, G0 } from '../artemis2/constants';

export type GiantId = 'jupiter' | 'saturn' | 'uranus' | 'neptune';
export interface Layer {
  bar: number;
  name: string;
  found: string;
}
export interface Giant {
  name: string;
  radius: number;
  /** At 1 bar. */
  g: number;
  t1: number;
  /** Coldest air, and the typical air far above it. */
  tCold: number;
  tHigh: number;
  /** kg per mole. */
  mu: number;
  escape: number;
  /** Speed of the cloud tops at the equator. The probe enters the same way the planet turns. */
  spin: number;
  /** What a probe for this planet is built to take. Jupiter pulls hardest, so its probe is the strongest. */
  maxG: number;
  layers: Layer[];
}
const km = 1000;
export const GIANTS: Record<GiantId, Giant> = {
  jupiter: {
    name: 'Jupiter', radius: 71_492 * km, g: 24.79, t1: 165, tCold: 110, tHigh: 160, mu: 0.00222, escape: 59.5 * km, spin: 12.6 * km, maxG: 350,
    layers: [
      { bar: 0.7, name: 'Ammonia clouds', found: 'White ammonia ice. These are the clouds you see from Earth.' },
      { bar: 2, name: 'Sulphur clouds', found: 'Ammonia joined with sulphur. Something here colours the brown belts.' },
      { bar: 5, name: 'Water clouds', found: 'Water. Lightning on Jupiter starts at this depth.' },
    ],
  },
  saturn: {
    name: 'Saturn', radius: 60_268 * km, g: 10.44, t1: 134, tCold: 84, tHigh: 140, mu: 0.00207, escape: 35.5 * km, spin: 9.9 * km, maxG: 75,
    layers: [
      { bar: 1.4, name: 'Ammonia clouds', found: 'The same ammonia ice as on Jupiter, but deeper and under thicker haze.' },
      { bar: 5, name: 'Sulphur clouds', found: 'Ammonia joined with sulphur, as models predicted. No probe has been here before.' },
      { bar: 11, name: 'Water clouds', found: 'Water. The giant storms that circle Saturn draw their power from it.' },
    ],
  },
  uranus: {
    name: 'Uranus', radius: 25_559 * km, g: 8.87, t1: 76, tCold: 53, tHigh: 110, mu: 0.00264, escape: 21.3 * km, spin: 2.6 * km, maxG: 60,
    layers: [
      { bar: 1.2, name: 'Methane clouds', found: 'Methane ice. The gas above it swallows red light and leaves blue-green.' },
      { bar: 3, name: 'Sulphide clouds', found: 'Hydrogen sulphide, the smell of rotten eggs.' },
      { bar: 12, name: 'Clear depths', found: 'Helium share measured. It tells how the planet formed.' },
    ],
  },
  neptune: {
    name: 'Neptune', radius: 24_764 * km, g: 11.15, t1: 72, tCold: 55, tHigh: 130, mu: 0.0026, escape: 23.5 * km, spin: 2.7 * km, maxG: 75,
    layers: [
      { bar: 1.5, name: 'Methane clouds', found: 'Methane ice, in air that is colder than liquid nitrogen.' },
      { bar: 5, name: 'Sulphide clouds', found: 'Hydrogen sulphide, as on Uranus.' },
      { bar: 12, name: 'Clear depths', found: 'The fastest winds in the Solar System are far above you now.' },
    ],
  },
};

const R = 8.314;
/** How strongly dry hydrogen warms when squeezed. */
const K = 0.3;
const L = 60 * km;

/** Pressure in bar, temperature and density at a height above the 1 bar level. */
export function airAt(p: Giant, z: number): { bar: number; t: number; rho: number } {
  const lapse = (K * p.g * p.mu) / R;
  const zCold = (p.t1 - p.tCold) / lapse;
  let t: number;
  let bar: number;
  if (z <= zCold) {
    t = p.t1 - lapse * z;
    bar = (t / p.t1) ** (1 / K);
  } else {
    // Above the coldest level the air slowly warms again.
    const h = z - zCold;
    const b = p.tHigh - p.tCold;
    t = p.tHigh - b * Math.exp(-h / L);
    const thick = (L / p.tHigh) * Math.log((p.tHigh * Math.exp(h / L) - b) / p.tCold);
    bar = (p.tCold / p.t1) ** (1 / K) * Math.exp((-p.g * p.mu * thick) / R);
  }
  return { bar, t, rho: (bar * 1e5 * p.mu) / (R * t) };
}
export function heightOf(p: Giant, bar: number): number {
  let lo = -600 * km;
  let hi = 1500 * km;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (airAt(p, mid).bar > bar) lo = mid;
    else hi = mid;
  }
  return lo;
}

export const PROBE = { mass: 339, inner: 121, front: 1.31, chute: 6, bare: 0.21, crush: 24, battery: 3600, tasteBelow: 162 };
const TOP = 1e-7;
export const ANGLE = { min: 1, max: 20, step: 0.5 };

interface Fall { z: number; v: number; tilt: number }
/** One step of flight along a curved planet. `tilt` is the angle below the horizon. Returns the load in g. */
function fall(p: Giant, s: Fall, mass: number, area: number, h: number): number {
  const drag = Math.min((0.5 * airAt(p, s.z).rho * s.v * s.v * area) / mass, (0.5 * s.v) / h);
  s.tilt = clamp(s.tilt + ((p.g - (s.v * s.v) / (p.radius + s.z)) * Math.cos(s.tilt) * h) / s.v, -Math.PI / 2, Math.PI / 2);
  s.v = Math.max(1, s.v + (p.g * Math.sin(s.tilt) - drag) * h);
  s.z -= s.v * Math.sin(s.tilt) * h;
  return drag / G0;
}
const entry = (p: Giant, angle: number): Fall => ({ z: heightOf(p, TOP), v: p.escape * 1.01 - p.spin, tilt: angle * DEG });

export interface Forecast { peak: number; skips: boolean; ok: boolean }
export function forecast(p: Giant, angle: number, limit = p.maxG): Forecast {
  const s = entry(p, angle);
  const top = s.z;
  let peak = 0;
  for (let i = 0; i < 40_000 && s.v > 900; i++) {
    peak = Math.max(peak, fall(p, s, PROBE.mass, PROBE.front, 0.05));
    if (s.tilt < 0 && s.z > top) return { peak, skips: true, ok: false };
  }
  return { peak, skips: false, ok: peak < limit * 0.8 };
}

export type DiveStep = 'aim' | 'entry' | 'chute' | 'shield' | 'sink' | 'plunge' | 'done';
export type DiveLoss = 'skipped' | 'crushedByG' | 'torn' | 'lateChute';
export interface DiveResult {
  success: boolean;
  loss?: DiveLoss;
  score: number;
  rows: Array<{ label: string; value: string; points: number; max: number }>;
}

export class Dive {
  readonly planet: Giant;
  step: DiveStep = 'aim';
  angle = 1;
  plan: Forecast;
  s: Fall;
  load = 0;
  peak = 0;
  time = 0;
  /** Seconds of battery left, counted from the parachute. */
  battery = PROBE.battery;
  warp = 1;
  /** Per layer: measured, missed, or not reached yet. */
  tasted: Array<boolean | null> = [null, null, null];
  result: DiveResult | null = null;
  log: Array<{ text: string; tone: 'info' | 'bad' }> = [];
  private top: number;

  constructor(readonly id: GiantId, readonly rules: Rules = RULES.normal) {
    this.planet = GIANTS[id];
    this.plan = forecast(this.planet, this.angle, this.maxG);
    this.s = entry(this.planet, this.angle);
    this.top = this.s.z;
  }
  /** Load that crushes this probe, g. */
  get maxG(): number {
    return Math.round(this.planet.maxG * this.rules.probe);
  }
  get air() {
    return airAt(this.planet, this.s.z);
  }
  get mach(): number {
    return this.s.v / Math.sqrt((1.42 * R * this.air.t) / this.planet.mu);
  }
  /** True once nothing is lost by cutting the parachute: the next layer can still be measured without it. */
  get cutNow(): boolean {
    const next = this.planet.layers[this.tasted.indexOf(null)];
    if (!next) return true;
    const { rho } = airAt(this.planet, heightOf(this.planet, next.bar));
    return Math.sqrt((2 * PROBE.inner * this.planet.g) / (rho * PROBE.bare)) < PROBE.tasteBelow * 0.9;
  }
  steer(dir: number): void {
    if (this.step !== 'aim') return;
    this.angle = clamp(this.angle + dir * ANGLE.step, ANGLE.min, ANGLE.max);
    this.plan = forecast(this.planet, this.angle, this.maxG);
  }
  /** The middle of the angles that work. */
  safeAngle(): number {
    const good: number[] = [];
    for (let a = ANGLE.min; a <= ANGLE.max; a += ANGLE.step) if (forecast(this.planet, a, this.maxG).ok) good.push(a);
    return good[Math.floor(good.length / 2)];
  }

  action(): boolean {
    switch (this.step) {
      case 'aim':
        if (!this.plan.ok) {
          this.angle = this.safeAngle();
          this.plan = forecast(this.planet, this.angle, this.maxG);
          return true;
        }
        return this.release();
      case 'chute':
        if (this.mach > 1.6) {
          this.lose('torn');
          return true;
        }
        this.step = 'shield';
        this.say('Parachute open.');
        return true;
      case 'shield':
        this.step = 'sink';
        this.say('Heat shield gone. The instruments breathe the air of another planet.');
        return true;
      case 'sink':
        this.step = 'plunge';
        this.say('Parachute cut. Falling fast.');
        return true;
      default:
        return false;
    }
  }
  /** Lets go at the chosen angle, safe or not. */
  release(): boolean {
    if (this.step !== 'aim') return false;
    this.s = entry(this.planet, this.angle);
    this.step = 'entry';
    this.say(`Entering at ${(this.s.v / 1000).toFixed(0)} km/s.`);
    return true;
  }

  advance(dt: number): void {
    if (this.step === 'aim') return;
    let left = dt * this.warp;
    while (left > 1e-9 && !this.result) {
      const h = Math.min(left, 0.05);
      this.tick(h);
      this.time += h;
      left -= h;
    }
  }
  private tick(h: number): void {
    const { s, step } = this;
    const open = step === 'shield' || step === 'sink';
    const mass = step === 'sink' || step === 'plunge' ? PROBE.inner : PROBE.mass;
    const area = open ? PROBE.chute : step === 'plunge' ? PROBE.bare : PROBE.front;
    const before = this.air.bar;
    this.load = fall(this.planet, s, mass, area, h);
    const { bar } = this.air;
    if (step === 'entry' || step === 'chute') {
      this.peak = Math.max(this.peak, this.load);
      if (this.load > this.maxG) return this.lose('crushedByG');
      if (s.tilt < 0 && s.z > this.top) return this.lose('skipped');
      if (step === 'entry' && this.mach < 1.6) {
        this.step = 'chute';
        this.warp = 1;
        this.say('Slow enough for the parachute.');
      } else if (step === 'chute' && bar > this.planet.layers[1].bar) this.lose('lateChute');
      return;
    }
    this.battery -= h;
    this.planet.layers.forEach((layer, i) => {
      if (this.tasted[i] !== null || before > layer.bar || bar < layer.bar) return;
      this.tasted[i] = step !== 'shield' && s.v < PROBE.tasteBelow;
      if (this.tasted[i]) this.say(`${layer.name}. ${layer.found}`);
      else this.say(step === 'shield' ? `${layer.name} missed: the heat shield still covers the instruments.` : `${layer.name} missed: too fast to measure.`, 'bad');
    });
    if (bar >= PROBE.crush || this.battery <= 0) this.finish(bar);
  }
  private finish(bar: number): void {
    const count = this.tasted.filter(Boolean).length;
    const rows = [
      { label: 'Layers measured', value: `${count} of 3`, points: count * 15, max: 45 },
      { label: 'Deepest pressure', value: `${bar.toFixed(1)} bar`, points: Math.round(40 * clamp(Math.log(1 + bar) / Math.log(1 + PROBE.crush), 0, 1)), max: 40 },
      { label: 'Highest load', value: `${this.peak.toFixed(0)} g`, points: Math.round(15 * clamp((this.planet.maxG - this.peak) / (this.planet.maxG * 0.3), 0, 1)), max: 15 },
    ];
    this.say(bar >= PROBE.crush ? 'Signal lost. The pressure has won.' : 'Battery empty. The signal fades.');
    this.step = 'done';
    this.result = { success: true, score: rows.reduce((a, r) => a + r.points, 0), rows };
  }
  private lose(loss: DiveLoss): void {
    this.step = 'done';
    this.say('Signal lost.', 'bad');
    this.result = { success: false, loss, score: 0, rows: [] };
  }
  private say(text: string, tone: 'info' | 'bad' = 'info'): void {
    this.log.push({ text, tone });
  }
}
