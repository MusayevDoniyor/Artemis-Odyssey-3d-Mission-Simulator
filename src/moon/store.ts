import type { Assist, MoonSnapshot } from '../sim/lunar/mission';
import type { ExSnapshot } from '../sim/world/expedition';
import type { GiantId } from '../sim/world/giants';
import type { WorldId } from '../sim/world/worlds';

export type Mode = 'moon' | 'mars' | 'free';
export type Short = 'dock' | 'iss' | 'dive';
const key = (mode: Mode | Short) => `artemisWorlds.${mode}.v2`;

export interface Checkpoint {
  label: string;
  state: MoonSnapshot | ExSnapshot;
}
export interface Saved {
  best: Partial<Record<Assist, number>>;
  /** Last checkpoint of an unfinished mission. */
  checkpoint: Checkpoint | null;
  /** Worlds landed on in free flight. */
  visited: Array<WorldId | GiantId>;
  /** Best race time at each place, seconds. */
  laps: Record<string, number>;
  /** Finds and old landers written down in the notebook. */
  notes: string[];
}

export function loadSaved(mode: Mode | Short): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(key(mode)) ?? 'null') as Partial<Saved> | null;
    if (raw && typeof raw.best === 'object') return { best: raw.best ?? {}, checkpoint: raw.checkpoint ?? null, visited: raw.visited ?? [], laps: raw.laps ?? {}, notes: raw.notes ?? [] };
  } catch {
    // Storage may be blocked or damaged; start clean.
  }
  return { best: {}, checkpoint: null, visited: [], laps: {}, notes: [] };
}

export function save(mode: Mode | Short, next: Saved): void {
  try {
    localStorage.setItem(key(mode), JSON.stringify(next));
  } catch {
    // Private mode or full storage: the game still works, it just forgets.
  }
}
