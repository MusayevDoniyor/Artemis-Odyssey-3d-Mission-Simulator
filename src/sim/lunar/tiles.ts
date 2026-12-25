import type { WorldId } from '../world/worlds';
import type { Tile } from './ground';

/** Description of a landing area, written by the terrain tools or made at run time. */
export interface SiteFile {
  /** The Moon when left out. */
  world?: WorldId;
  size: number;
  levels: Array<{ file: string; cell: number; min: number; max: number }>;
  latitude: number;
  longitude: number;
  elevation: number;
  aim: number[];
  /** Bearing of the x axis, degrees clockwise from north. Toward the south pole when left out. */
  bearing?: number;
  sun: { elevation: number; azimuth: number };
  earth?: { elevation: number; azimuth: number };
}

/** Rebuilds one height tile from its unpacked bytes: low bytes, high bytes of row deltas, then sunlight. */
export function decodeTile(bytes: Uint8Array, size: number, level: SiteFile['levels'][number]): Tile {
  const n = size * size;
  const heights = new Float32Array(n);
  const scale = (level.max - level.min) / 65535;
  for (let r = 0; r < size; r++) {
    let q = 0;
    for (let k = r * size; k < (r + 1) * size; k++) {
      q = (q + bytes[k] + (bytes[n + k] << 8)) & 0xffff;
      heights[k] = level.min + q * scale;
    }
  }
  return { cell: level.cell, size, heights, light: bytes.slice(2 * n, 3 * n) };
}
