import { useSyncExternalStore } from 'react';

export type QualityLevel = 'auto' | 'low' | 'medium' | 'high';
/** What the player chose. The same for every mission, and kept between visits. */
export interface Settings {
  muted: boolean;
  /** 0 to 1. */
  music: number;
  /** 0 to 1. */
  sound: number;
  quality: QualityLevel;
  /** How far the view turns for the same movement; 1 is normal. */
  mouse: number;
  invert: boolean;
  shake: boolean;
  fps: boolean;
}

const KEY = 'artemisWorlds.settings';
export const DEFAULTS: Settings = { muted: false, music: 0.5, sound: 0.7, quality: 'auto', mouse: 1, invert: false, shake: true, fps: false };

/** Takes only sound values from what was stored; the rest stays normal. */
export function readSettings(raw: string | null): Settings {
  let kept: Partial<Record<keyof Settings, unknown>> = {};
  try {
    kept = JSON.parse(raw ?? '{}') ?? {};
  } catch {
    // Damaged text counts as no choice at all.
  }
  const size = (key: 'music' | 'sound' | 'mouse', low: number, high: number) => {
    const v = kept[key];
    return typeof v === 'number' && v >= low && v <= high ? v : DEFAULTS[key];
  };
  const flag = (key: 'muted' | 'invert' | 'shake' | 'fps') => (typeof kept[key] === 'boolean' ? kept[key] : DEFAULTS[key]);
  return {
    muted: flag('muted'), music: size('music', 0, 1), sound: size('sound', 0, 1), mouse: size('mouse', 0.3, 2.5),
    quality: (['low', 'medium', 'high'] as const).find((q) => q === kept.quality) ?? 'auto',
    invert: flag('invert'), shake: flag('shake'), fps: flag('fps'),
  };
}

let now: Settings = DEFAULTS;
try {
  now = readSettings(localStorage.getItem(KEY));
} catch {
  // Storage may be blocked; the normal settings are used.
}
const listeners = new Set<() => void>();
export const settings = (): Settings => now;
export function onSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function change(part: Partial<Settings>): void {
  now = { ...now, ...part };
  try {
    localStorage.setItem(KEY, JSON.stringify(now));
  } catch {
    // The choice still holds until the page closes.
  }
  for (const listener of listeners) listener();
}
export const useSettings = (): Settings => useSyncExternalStore(onSettings, settings);
