import { flagOf } from './flags';

export const EMBLEMS = ['none', 'star', 'moon', 'planet', 'atom', 'bolt', 'heart'] as const;
export const PATTERNS = ['none', 'stripes', 'rings', 'checks', 'swirl', 'stars', 'flag'] as const;
export const FINISHES = ['original', 'matte', 'gloss', 'metal'] as const;
/** How a rocket is painted. A colour of -1 is the one it was built with; for letters it is black or white, whichever reads better. */
export interface Livery {
  /** Name of the player's own rocket. */
  name: string;
  flag: string;
  text: string;
  /** Turned on its side, bottom to top, instead of letter under letter. */
  sideways: boolean;
  /** Second line, on the upper stage. */
  small: string;
  emblem: (typeof EMBLEMS)[number];
  pattern: (typeof PATTERNS)[number];
  finish: (typeof FINISHES)[number];
  body: number;
  upper: number;
  nose: number;
  booster: number;
  letters: number;
  accent: number;
}
export type Tint = 'body' | 'upper' | 'nose' | 'booster' | 'letters' | 'accent';
export const TINTS: Tint[] = ['body', 'upper', 'nose', 'booster', 'letters', 'accent'];
export const TEXT_MAX = 14;
export const COLORS: Array<[string, number]> = [
  ['White', 0xefeee9], ['Black', 0x202327], ['Grey', 0x9aa1a8], ['Orange', 0xc2682c], ['Red', 0xb3261e], ['Yellow', 0xf2b705],
  ['Green', 0x1f8a4c], ['Turquoise', 0x0099b5], ['Blue', 0x2456a6], ['Navy', 0x16244d], ['Purple', 0x6b3fa0], ['Pink', 0xe27aa0],
];
const PLAIN: Livery = { name: '', flag: '', text: '', sideways: false, small: '', emblem: 'none', pattern: 'none', finish: 'original', body: -1, upper: -1, nose: -1, booster: -1, letters: -1, accent: 0xb3261e };
/** What the rockets carry before anyone repaints them. */
const BUILT: Record<string, Partial<Livery>> = {
  sls: { flag: 'us', text: 'USA' }, saturn: { flag: 'us', text: 'USA' }, falcon: { flag: 'us' }, starship: { flag: 'us' }, soyuz: { flag: 'ru' },
};
export const builtLivery = (id: string): Livery => ({ ...PLAIN, ...BUILT[id] });

/** A stored livery with anything missing or damaged replaced by the original. */
export function readLivery(id: string, raw: unknown): Livery {
  const base = builtLivery(id);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const words = (k: 'name' | 'text' | 'small') => (typeof r[k] === 'string' ? (r[k] as string).slice(0, TEXT_MAX) : base[k]);
  const one = <T extends string>(k: string, list: readonly T[], or: T): T => (list.includes(r[k] as T) ? (r[k] as T) : or);
  const out: Livery = {
    ...base, name: words('name'), text: words('text'), small: words('small'),
    flag: r.flag === '' || (typeof r.flag === 'string' && flagOf(r.flag)) ? (r.flag as string) : base.flag,
    sideways: typeof r.sideways === 'boolean' ? r.sideways : base.sideways,
    emblem: one('emblem', EMBLEMS, base.emblem), pattern: one('pattern', PATTERNS, base.pattern), finish: one('finish', FINISHES, base.finish),
  };
  for (const k of TINTS) if (Number.isInteger(r[k]) && (r[k] as number) >= -1 && (r[k] as number) <= 0xffffff) out[k] = r[k] as number;
  return out;
}

const KEY = 'artemisWorlds.livery.v1';
const stored = (): Record<string, unknown> => {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null;
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
};
export const loadLivery = (id: string): Livery => readLivery(id, stored()[id]);
export function saveLivery(id: string, look: Livery): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...stored(), [id]: look }));
  } catch {
    // The paint still shows in this visit.
  }
}

/** A new look at random that keeps the words and the flag. */
export function randomLivery(now: Livery, random = Math.random): Livery {
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const color = () => pick(COLORS)[1];
  const body = color();
  let accent = color();
  while (accent === body) accent = COLORS[(COLORS.findIndex((c) => c[1] === accent) + 1) % COLORS.length][1];
  return {
    ...now, body, upper: random() < 0.6 ? body : color(), nose: accent, booster: random() < 0.5 ? body : accent, letters: -1, accent,
    pattern: pick(PATTERNS.slice(0, -1)), emblem: pick(EMBLEMS), finish: pick(FINISHES.slice(1)),
  };
}
