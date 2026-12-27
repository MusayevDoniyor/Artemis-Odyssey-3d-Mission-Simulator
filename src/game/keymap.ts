/** Keys the player may move, by the code each has at first, with what they do. The same letter does one kind of job in every mission. */
export const JOBS: Array<[code: string, job: string]> = [
  ['KeyW', 'Forward, closer, more throttle'],
  ['KeyS', 'Back, brake, less throttle'],
  ['KeyA', 'Left, tilt back'],
  ['KeyD', 'Right, tilt over'],
  ['KeyR', 'Up, slower descent, full power, later burn'],
  ['KeyF', 'Down, lights, cut the parachute, earlier burn'],
  ['KeyE', 'Get on or off, shelter, ask Houston'],
  ['KeyG', 'Autopilot, land by hand, plan a burn'],
  ['KeyV', 'First person, rocket camera, cabin, burn direction'],
  ['KeyC', 'Docking camera, rover height, burn step'],
  ['KeyM', 'Map'],
  ['KeyN', 'Faster time, next event'],
  ['Comma', 'Slower time'],
  ['Period', 'Faster time'],
  ['KeyJ', 'Jump'],
  ['KeyT', 'Race, hold attitude'],
  ['KeyQ', 'Drive the robot'],
  ['KeyL', 'Leave this world'],
  ['KeyB', 'Whole view in the hangar and the map'],
  ['Digit1', 'Wheels: drive'],
  ['Digit2', 'Wheels: crab'],
  ['Digit3', 'Wheels: spin'],
  ['Digit4', 'Wheels: crawl or walk'],
];
const MOVABLE = new Set(JOBS.map(([code]) => code));

/** Moved keys only: first code to the code of the key that now does its job. */
export type KeyMap = Readonly<Record<string, string>>;

/** Letters, digits and signs. Space, Esc, Shift, O, P and the arrows always keep their own work. */
export const allowed = (key: string): boolean =>
  /^(Key[A-Z]|Digit\d|Numpad\w+|Comma|Period|Slash|Semicolon|Quote|Bracket(Left|Right)|Backslash|Minus|Equal|Backquote)$/.test(key) && key !== 'KeyO' && key !== 'KeyP' && key !== 'NumpadEnter';

export const keyFor = (map: KeyMap, code: string): string => map[code] ?? code;

/** The job of a pressed key, as the code it has at first. A key whose job moved away does nothing. */
export function jobOf(map: KeyMap, key: string): string {
  for (const code in map) if (map[code] === key) return code;
  return key in map ? '' : key;
}

/** Gives `key` the job of `code`. If the key had a job, that job takes the key that became free. */
export function bind(map: KeyMap, code: string, key: string): KeyMap {
  if (!allowed(key) || !MOVABLE.has(code)) return map;
  const next: Record<string, string> = { ...map };
  const other = jobOf(map, key);
  if (MOVABLE.has(other)) next[other] = keyFor(map, code);
  next[code] = key;
  for (const c in next) if (next[c] === c) delete next[c];
  return next;
}

/** Takes a stored map only when every job still has a key of its own. */
export function readKeys(kept: unknown): KeyMap {
  if (typeof kept !== 'object' || kept === null || Array.isArray(kept)) return {};
  const map = kept as Record<string, string>;
  for (const code in map) if (!MOVABLE.has(code) || typeof map[code] !== 'string' || !allowed(map[code])) return {};
  const used = JOBS.map(([code]) => keyFor(map, code));
  return new Set(used).size === used.length ? { ...map } : {};
}

const SIGNS: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
};
export const keyName = (key: string): string => SIGNS[key] ?? key.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
