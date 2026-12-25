/** Height field of the landing area: nested square tiles, finest first, all centred on the site. */
export interface Tile {
  cell: number;
  size: number;
  /** Metres above the site, row by row: index = row (z) * size + column (x). */
  heights: Float32Array;
  /** Share of the Sun's disc in view, 0 to 255, same layout. */
  light: Uint8Array;
}

export interface Ground {
  height(x: number, z: number): number;
  /** Sunlight reaching the ground, 0 to 1. */
  light?(x: number, z: number): number;
}

export function tiledGround(tiles: Tile[]): Ground {
  const sample = (t: Tile, h: ArrayLike<number>, x: number, z: number) => {
    const max = t.size - 1.001;
    const c = Math.min(max, Math.max(0, x / t.cell + t.size / 2));
    const r = Math.min(max, Math.max(0, z / t.cell + t.size / 2));
    const i = Math.floor(r);
    const j = Math.floor(c);
    const f = r - i;
    const g = c - j;
    const k = i * t.size + j;
    return (h[k] * (1 - g) + h[k + 1] * g) * (1 - f) + (h[k + t.size] * (1 - g) + h[k + t.size + 1] * g) * f;
  };
  const pick = (x: number, z: number) => {
    const reach = Math.max(Math.abs(x), Math.abs(z));
    return tiles.find((t) => reach < (t.size / 2 - 2) * t.cell) ?? tiles[tiles.length - 1];
  };
  return {
    height(x, z) {
      const t = pick(x, z);
      return sample(t, t.heights, x, z);
    },
    light(x, z) {
      const t = pick(x, z);
      return sample(t, t.light, x, z) / 255;
    },
  };
}

export const flatGround: Ground = { height: () => 0 };

/** Slope in degrees under the four landing legs, and the height the legs would rest at. */
export function footing(ground: Ground, x: number, z: number, radius: number): { slope: number; rest: number } {
  let lo = Infinity;
  let hi = -Infinity;
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const h = ground.height(x + Math.cos(a) * radius, z + Math.sin(a) * radius);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
    sum += h;
  }
  return { slope: (Math.atan((hi - lo) / (2 * radius)) * 180) / Math.PI, rest: Math.max(sum / 8, ground.height(x, z)) };
}
