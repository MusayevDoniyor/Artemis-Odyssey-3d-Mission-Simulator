import type { ReactNode } from 'react';
import { MAIN_SPEED } from '../sim/artemis2/entry';
import { RULES, type Level, type Rules } from '../sim/common/rules';
import { change, settings, useSettings } from './settings';

const LEVELS: Array<[Level, string, string]> = [
  ['easy', 'Easy', 'Craft take harder knocks.'],
  ['normal', 'Normal', 'The usual limits.'],
  ['hard', 'Hard', 'Craft break sooner.'],
];
/** Rules for a mission that starts or goes on from a checkpoint now. */
export const rules = (): Rules => RULES[settings().level];
/** A score on Easy is shown but not kept: it would push out one that was flown within tighter limits. */
export const counts = (r: Rules): boolean => r !== RULES.easy;
const short = (v: number) => String(Math.round(v * 10) / 10);

/** Puts the limits that hold now into a text: "Touch down under [down] m/s". */
export function limits(text: string, r: Rules): string {
  const { touchdown: t, dock } = r;
  const now: Record<string, string> = {
    down: short(t.vertical), soft: short((t.vertical * 2) / 3), drift: short(t.horizontal), mach: short(r.mach),
    slow: short(dock.slow * 100), fast: short(dock.fast * 100), off: short(dock.offset * 100), entry: short(r.entryG), chutes: String(Math.round(MAIN_SPEED * r.chutes)),
  };
  return text.replace(/\[(\w+)\]/g, (whole, name: string) => now[name] ?? whole);
}

/** What a level means for a landing whose fuel is limited. */
export const landing = (r: Rules): string =>
  limits('Land under [down] m/s, drifting under [drift] m/s.', r) + (r.burn < 1 ? ' Fuel lasts longer.' : r.burn > 1 ? ' Fuel runs out faster.' : '');

/** Choice of difficulty. `fact` tells what the chosen level means in this mission. */
export function LevelPicker({ fact }: { fact?: (r: Rules) => ReactNode }) {
  const { level } = useSettings();
  return (
    <div className="gl">
      <div className="gl-row" role="group" aria-label="Difficulty">
        <span>Difficulty</span>
        {LEVELS.map(([id, name]) => (
          <button key={id} aria-pressed={level === id} onClick={(e) => {
            change({ level: id });
            // After a click with the mouse SPACE should start the mission, not press this again.
            if (e.detail > 0) e.currentTarget.blur();
          }}>{name}</button>
        ))}
      </div>
      <p>{LEVELS.find(([id]) => id === level)![2]} {fact?.(RULES[level])}</p>
    </div>
  );
}
/** For the report at the end: which level it was flown on. */
const levelName = (r: Rules): string => LEVELS.find(([id]) => RULES[id] === r)![1];
/** For the report after a loss: the next try can be easier or harder. */
export function Flown({ on, lost }: { on: Rules; lost: boolean }) {
  return (
    <>
      <p className="af-note">Flown on {levelName(on)}. {counts(on) ? 'Points are counted the same way on every level.' : 'Best scores are kept on Normal and Hard.'}</p>
      {lost && <LevelPicker fact={() => 'Counts from your next try.'} />}
    </>
  );
}
