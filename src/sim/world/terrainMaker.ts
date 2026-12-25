/**
 * Makes a landing area anywhere on a world. The large shapes come from the measured height map of the
 * whole world; relief finer than the map's own spacing is generated, with roughness set per world.
 */
import { clamp, DEG } from '../artemis2/constants';
import { tiledGround, type Tile } from '../lunar/ground';
import type { SiteFile } from '../lunar/tiles';
import { WORLDS, type WorldId } from './worlds';

export const MAP = { width: 2048, height: 1024 };
/** Lowest height and metres per unit of each stored map, as printed by tools/world-terrain/globes.py. */
export const GLOBES: Record<WorldId, { min: number; step: number }> = {
  moon: { min: -8937, step: 6 }, mars: { min: -8122, step: 8 }, mercury: { min: -10718, step: 5 },
  venus: { min: -2886, step: 6 }, ceres: { min: -27929, step: 6 }, pluto: { min: -4034, step: 4 },
};
/**
 * rough: slope of generated hills. craters: how many, 1 is the Moon. dunes: height of wind ripples, m.
 * sun: height of the Sun, degrees. tilt: of the axis, which limits how high the Sun climbs near the poles.
 */
const STYLE: Record<WorldId, { rough: number; craters: number; dunes: number; sun: number; tilt: number }> = {
  moon: { rough: 0.04, craters: 1, dunes: 0, sun: 13, tilt: 1.5 },
  mercury: { rough: 0.042, craters: 1.1, dunes: 0, sun: 15, tilt: 0 },
  ceres: { rough: 0.045, craters: 0.9, dunes: 0, sun: 15, tilt: 4 },
  pluto: { rough: 0.036, craters: 0.2, dunes: 0.5, sun: 18, tilt: 57 },
  mars: { rough: 0.032, craters: 0.35, dunes: 0.45, sun: 24, tilt: 25 },
  venus: { rough: 0.034, craters: 0, dunes: 0, sun: 40, tilt: 3 },
};
const SIZE = 768;
const SUN_AZIMUTH = -125;

export function decodeGlobe(bytes: Uint8Array, world: WorldId): Float32Array {
  const { min, step } = GLOBES[world];
  const n = MAP.width * MAP.height;
  const out = new Float32Array(n);
  for (let r = 0; r < MAP.height; r++) {
    let q = 0;
    for (let k = r * MAP.width; k < (r + 1) * MAP.width; k++) {
      q = (q + bytes[k] + (bytes[n + k] << 8)) & 0xffff;
      out[k] = min + q * step;
    }
  }
  return out;
}
/** Smooth (Catmull-Rom) height of the whole-world map at a place, degrees. */
export function globeHeight(map: Float32Array, lat: number, lon: number): number {
  const y = clamp((90 - lat) * (MAP.height / 180) - 0.5, 0, MAP.height - 1);
  const x = (((lon + 180) % 360) + 360) % 360 * (MAP.width / 360) - 0.5;
  const j = Math.floor(x);
  const i = Math.floor(y);
  const w = (t: number) => [((-t + 2) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((-3 * t + 4) * t + 1) * t / 2, ((t - 1) * t * t) / 2];
  const wx = w(x - j);
  const wy = w(y - i);
  let sum = 0;
  for (let a = 0; a < 4; a++) {
    const row = clamp(i + a - 1, 0, MAP.height - 1) * MAP.width;
    let s = 0;
    for (let b = 0; b < 4; b++) s += wx[b] * map[row + ((j + b - 1 + MAP.width) % MAP.width)];
    sum += wy[a] * s;
  }
  return sum;
}

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 974711);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, y: number, seed: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const f = x - i;
  const g = y - j;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const v = g * g * g * (g * (g * 6 - 15) + 10);
  const a = hash(i, j, seed);
  const b = hash(i + 1, j, seed);
  const c = hash(i, j + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + hash(i + 1, j + 1, seed)) * u * v - 0.5;
}

/** Height of the Sun at night, degrees. */
const NIGHT = -14;
export interface MadeSite {
  file: SiteFile;
  tiles: Tile[];
}

export function makeSite(map: Float32Array, id: WorldId, lat: number, lon: number, night = false): MadeSite {
  const world = WORLDS[id];
  const style = STYLE[id];
  const R = world.radius;
  const seed = Math.round((lat + 90) * 1000) * 7 + Math.round((lon + 180) * 1000);
  // Small worlds curve away sooner, so their outer tiles are smaller too.
  const shrink = Math.min(1, R / 1_500_000);
  const cells = [2.5, 10, 50, 300 * Math.sqrt(shrink), 1800 * shrink];
  const spacing = ((2 * Math.PI * R) / MAP.width) * 1.5;
  const base = globeHeight(map, lat, lon);

  const [sl, cl] = [Math.sin(lat * DEG), Math.cos(lat * DEG)];
  // Flying east: x is east, z is south.
  const place = (x: number, z: number): [number, number] => {
    const d = Math.max(1e-6, Math.hypot(x, z));
    const a = d / R;
    const s = Math.sin(a) / d;
    const c = Math.cos(a);
    const north = -z * s;
    const y = clamp(c * sl + north * cl, -1, 1);
    return [Math.asin(y) / DEG, lon + Math.atan2(x * s, c * cl - north * sl) / DEG];
  };
  const tiles: Tile[] = [];
  const craters = cells.map((cell, n) => {
    let k = seed + n * 7919;
    const rnd = () => hash(k++, n, 77);
    const half = (SIZE / 2) * cell;
    const small = 1.6 * cell;
    const large = Math.min(n < 4 ? 1.6 * cells[n + 1] : 0, spacing * 0.6);
    const list: Array<[number, number, number, number]> = [];
    if (large <= small) return list;
    const count = Math.round(1300 * style.craters);
    for (let i = 0; i < count; i++) {
      const r = Math.min(large, small * Math.pow(1 - rnd(), -0.52));
      const x = (rnd() * 2 - 1) * half;
      const z = (rnd() * 2 - 1) * half;
      // The middle stays free of fresh craters, so there is always a place to come down.
      if (Math.hypot(x, z) > 30 + r * 1.6) list.push([x, z, r, Math.pow(rnd(), 1.7)]);
    }
    return list;
  });
  const smooth = (e: number) => e * e * (3 - 2 * e);

  for (let n = cells.length - 1; n >= 0; n--) {
    const cell = cells[n];
    const h = new Float32Array(SIZE * SIZE);
    // The measured shape changes slowly, so it is read on a coarse grid and interpolated.
    const M = 97;
    const coarse = new Float32Array(M * M);
    const stride = SIZE / (M - 1);
    for (let r = 0; r < M; r++) for (let c = 0; c < M; c++) coarse[r * M + c] = globeHeight(map, ...place((c * stride - SIZE / 2) * cell, (r * stride - SIZE / 2) * cell)) - base;
    const waves: Array<[number, number, number]> = [];
    for (let len = spacing, o = 0; len > 2.2 * cell; len /= 2.1, o++) waves.push([1 / len, style.rough * len * 1.1 * Math.min(1, Math.pow(400 / len, 0.2)) * Math.min(1, Math.pow(len / 60, 0.35)), seed + o * 131]);
    for (let r = 0; r < SIZE; r++) {
      const z = (r - SIZE / 2) * cell;
      const v = r / stride;
      const i = Math.floor(v);
      const f = v - i;
      for (let c = 0; c < SIZE; c++) {
        const x = (c - SIZE / 2) * cell;
        const u = c / stride;
        const j = Math.floor(u);
        const g = u - j;
        const k = i * M + j;
        let y = (coarse[k] * (1 - g) + coarse[k + 1] * g) * (1 - f) + (coarse[k + M] * (1 - g) + coarse[k + M + 1] * g) * f;
        for (const [w, a, s] of waves) y += a * noise(x * w + 0.37 * z * w, z * w - 0.37 * x * w, s);
        if (style.dunes && cell < 8) {
          const warp = noise(x / 90, z / 90, seed + 5) * 9;
          const p = (((x * 0.83 + z * 0.55) / 19 + warp * 0.33) % 1 + 1) % 1;
          y += style.dunes * (p < 0.7 ? p / 0.7 : (1 - p) / 0.3) * clamp(noise(x / 160, z / 160, seed + 9) * 4 + 0.4, 0, 1);
        }
        h[r * SIZE + c] = y;
      }
    }
    for (let m = n; m < cells.length; m++) {
      for (const [px, pz, rr, fresh] of craters[m]) {
        const e = 2.1 * rr;
        const a = Math.max(0, Math.ceil((pz - e) / cell + SIZE / 2));
        const b = Math.min(SIZE - 1, Math.floor((pz + e) / cell + SIZE / 2));
        const p = Math.max(0, Math.ceil((px - e) / cell + SIZE / 2));
        const q = Math.min(SIZE - 1, Math.floor((px + e) / cell + SIZE / 2));
        const deep = rr * (0.1 + 0.26 * fresh);
        const rim = rr * 0.06 * (0.4 + fresh);
        for (let r = a; r <= b; r++) {
          for (let c = p; c <= q; c++) {
            const d = Math.hypot((c - SIZE / 2) * cell - px, (r - SIZE / 2) * cell - pz) / rr;
            h[r * SIZE + c] += d < 1 ? deep * (d * d - 1) + rim : rim * Math.exp(-(d - 1) * 3.6) * clamp((2.1 - d) * 3, 0, 1);
          }
        }
      }
    }
    if (n < cells.length - 1) {
      // Blend the rim into the coarser tile, so the surface has no steps.
      const outer = tiles[0];
      const ground = tiledGround([outer]);
      const band = 40;
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          const inside = Math.min(r, c, SIZE - 1 - r, SIZE - 1 - c);
          if (inside >= band) continue;
          const w = smooth(Math.max(0, (inside - 2) / (band - 2)));
          h[r * SIZE + c] = h[r * SIZE + c] * w + ground.height((c - SIZE / 2) * cell, (r - SIZE / 2) * cell) * (1 - w);
        }
      }
    }
    tiles.unshift({ cell, size: SIZE, heights: h, light: new Uint8Array(SIZE * SIZE).fill(255) });
  }
  const sun = night ? NIGHT : Math.max(1, Math.min(style.sun, 90 - Math.abs(lat) + style.tilt));
  const zero = tiledGround(tiles).height(0, 0);
  for (const t of tiles) for (let k = 0; k < t.heights.length; k++) t.heights[k] -= zero;

  // Under the clouds of Venus light comes from everywhere; elsewhere hills cast shadows.
  if (night) for (const t of tiles) t.light.fill(0);
  else if (id !== 'venus') for (const t of tiles) shadows(t, tiles, sun, R);
  const file: SiteFile = {
    world: id, size: SIZE, latitude: lat, longitude: lon, bearing: 90, elevation: Math.round(base + zero), aim: [0, 0],
    sun: { elevation: sun, azimuth: SUN_AZIMUTH },
    levels: tiles.map((t) => ({ file: '', cell: t.cell, min: 0, max: 0 })),
  };
  return { file, tiles };
}

/** Marches from every second point toward the Sun over the curved ground. */
function shadows(t: Tile, tiles: Tile[], sun: number, R: number): void {
  const ground = tiledGround(tiles.slice(tiles.indexOf(t)));
  const half = SIZE / 2;
  const lit = new Float32Array(half * half);
  const dx = Math.cos(SUN_AZIMUTH * DEG);
  const dz = Math.sin(SUN_AZIMUTH * DEG);
  const steep = Math.tan((sun + 0.4) * DEG);
  for (let r = 0; r < half; r++) {
    for (let c = 0; c < half; c++) {
      const x = (c - half / 2) * 2 * t.cell;
      const z = (r - half / 2) * 2 * t.cell;
      const y = t.heights[r * 2 * SIZE + c * 2];
      let top = -9;
      for (let d = 1.6 * t.cell; d < 24_000 && top < steep; d *= 1.17) top = Math.max(top, (ground.height(x + dx * d, z + dz * d) - y - (d * d) / (2 * R)) / d);
      lit[r * half + c] = clamp((sun - Math.atan(top) / DEG) / 0.8 + 0.5, 0, 1) * 255;
    }
  }
  for (let r = 0; r < SIZE; r++) {
    const i = Math.min(half - 2, r >> 1);
    const f = Math.min(1, r / 2 - i);
    for (let c = 0; c < SIZE; c++) {
      const j = Math.min(half - 2, c >> 1);
      const g = Math.min(1, c / 2 - j);
      const k = i * half + j;
      t.light[r * SIZE + c] = (lit[k] * (1 - g) + lit[k + 1] * g) * (1 - f) + (lit[k + half] * (1 - g) + lit[k + half + 1] * g) * f;
    }
  }
}
