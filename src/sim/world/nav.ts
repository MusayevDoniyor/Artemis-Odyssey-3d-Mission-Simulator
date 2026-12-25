/** Finds gentle ways over the land: a grid of travel costs, and the cheapest way downhill to a goal. */
import { clamp } from '../artemis2/constants';
import type { Ground } from '../lunar/ground';

const CELL = 10;
const HALF = 74;
const N = HALF * 2 + 1;
/** Slopes the planner refuses, as rise over run (18 degrees). */
const WALL = 0.325;

export type Field = Float32Array;

export class Nav {
  private slope = new Float32Array(N * N);
  /** Metres from the centre to the edge of the planned area. */
  static readonly reach = HALF * CELL;

  constructor(ground: Ground, private cx: number, private cz: number) {
    const h = new Float32Array((N + 1) * (N + 1));
    for (let r = 0; r <= N; r++) for (let c = 0; c <= N; c++) h[r * (N + 1) + c] = ground.height(cx + (c - HALF - 0.5) * CELL, cz + (r - HALF - 0.5) * CELL);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const k = r * (N + 1) + c;
        const [a, b, d, e] = [h[k], h[k + 1], h[k + N + 1], h[k + N + 2]];
        this.slope[r * N + c] = Math.max(Math.abs(b - a), Math.abs(e - d), Math.abs(d - a), Math.abs(e - b), Math.abs(e - a) * 0.707, Math.abs(d - b) * 0.707) / CELL;
      }
    }
  }
  private at(x: number, z: number): number {
    const c = clamp(Math.round((x - this.cx) / CELL) + HALF, 0, N - 1);
    const r = clamp(Math.round((z - this.cz) / CELL) + HALF, 0, N - 1);
    return r * N + c;
  }
  /** Cost of the best way from every cell to a point; infinite where no way exists. */
  field(x: number, z: number): Field {
    const cost = new Float32Array(N * N).fill(Infinity);
    const heap: Array<[number, number]> = [];
    const push = (d: number, k: number) => {
      let i = heap.push([d, k]) - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const end = heap.pop()!;
      if (heap.length) {
        heap[0] = end;
        for (let i = 0; ;) {
          let s = i;
          for (const j of [2 * i + 1, 2 * i + 2]) if (j < heap.length && heap[j][0] < heap[s][0]) s = j;
          if (s === i) break;
          [heap[s], heap[i]] = [heap[i], heap[s]];
          i = s;
        }
      }
      return top;
    };
    const start = this.at(x, z);
    cost[start] = 0;
    push(0, start);
    while (heap.length) {
      const [d, k] = pop();
      if (d > cost[k]) continue;
      const r = Math.floor(k / N);
      const c = k % N;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if ((!dr && !dc) || r + dr < 0 || r + dr >= N || c + dc < 0 || c + dc >= N) continue;
          const j = (r + dr) * N + c + dc;
          const s = this.slope[j];
          if (s > WALL && j !== start) continue;
          const next = d + CELL * Math.hypot(dr, dc) * (1 + (s / 0.12) ** 2);
          if (next < cost[j]) {
            cost[j] = next;
            push(next, j);
          }
        }
      }
    }
    return cost;
  }
  cost(f: Field, x: number, z: number): number {
    return f[this.at(x, z)];
  }
  /** Point a few cells further along the best way, or null when there is none. */
  ahead(f: Field, x: number, z: number, cells = 3): [number, number] | null {
    let k = this.at(x, z);
    for (let i = 0; i < cells; i++) {
      const r = Math.floor(k / N);
      const c = k % N;
      let best = k;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (r + dr < 0 || r + dr >= N || c + dc < 0 || c + dc >= N) continue;
          const j = (r + dr) * N + c + dc;
          if (f[j] < f[best]) best = j;
        }
      }
      k = best;
    }
    if (!Number.isFinite(f[k])) return null;
    return [this.cx + ((k % N) - HALF) * CELL, this.cz + (Math.floor(k / N) - HALF) * CELL];
  }
}
