import type { Assist, MissionSnapshot } from '../sim/artemis2/mission';

const KEY = 'artemis2.v1';

export interface Saved {
  best: Partial<Record<Assist, number>>;
  /** Last checkpoint of an unfinished flight. */
  checkpoint: { label: string; state: MissionSnapshot } | null;
}

export function loadSaved(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (raw && typeof raw.best === 'object') return { best: raw.best ?? {}, checkpoint: raw.checkpoint ?? null };
  } catch {
    // Storage may be blocked or damaged; start clean.
  }
  return { best: {}, checkpoint: null };
}

export function save(next: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or full storage: the game still works, it just forgets.
  }
}
