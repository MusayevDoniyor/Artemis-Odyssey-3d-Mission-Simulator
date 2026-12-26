import { useState } from 'react';
import type { RocketSpec } from '../sim/rocket/spec';
import { flagFile, FLAGS, flagOf } from './flags';
import { BUILT, COLORS, EMBLEMS, FINISHES, PATTERNS, randomLivery, TEXT_MAX, type Livery, type Tint } from './livery';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const nice = (s: string) => s[0].toUpperCase() + s.slice(1);
/** Everything about a rocket, a rover or a suit that is only paint. */
export function Paintshop({ id, spec, look, set, setAll, save }: { id: string; spec?: RocketSpec; look: Livery; set: (l: Livery) => void; setAll: () => void; save: () => void }) {
  const [find, setFind] = useState('');
  const [done, setDone] = useState('');
  const [tint, setTint] = useState<Tint>('body');
  const change = (l: Livery) => {
    setDone('');
    set(l);
  };
  const put = (p: Partial<Livery>) => change({ ...look, ...p });
  const found = FLAGS.filter((f) => f.name.toLowerCase().includes(find.trim().toLowerCase()));
  const flag = flagOf(look.flag);
  const name = (flag?.short ?? flag?.name ?? '').toUpperCase();
  const word = name.length <= TEXT_MAX ? name : '';
  const tints: Array<[Tint, string]> = !spec ? [['body', id === 'suit' ? 'Cloth' : 'Panels'], ...(id === 'suit' ? [] : [['nose', 'Metal trim'] as [Tint, string]]), ['letters', 'Letters']] : [
    ['body', 'First stage'], ['upper', spec.stages.length > 2 ? 'Upper stages' : 'Second stage'], ['nose', 'Nose and trim'],
    ...(spec.straps ? [['booster', 'Boosters'] as [Tint, string]] : []), ['letters', 'Letters'], ['accent', 'Pattern and badge'],
  ];
  const choices = <K extends 'emblem' | 'pattern' | 'finish'>(title: string, k: K, list: readonly Livery[K][]) => (
    <fieldset>
      <legend>{title}</legend>
      {list.map((v) => <button key={v} aria-pressed={look[k] === v} disabled={v === 'flag' && !flag} onClick={() => put({ [k]: v } as Partial<Livery>)}>{nice(v)}</button>)}
    </fieldset>
  );
  const field = (title: string, k: 'name' | 'text' | 'small', hint: string) => (
    <label>{title}<input type="text" value={look[k]} maxLength={TEXT_MAX} placeholder={hint} spellCheck={false} autoComplete="off" onChange={(e) => put({ [k]: e.target.value })} /></label>
  );
  return (
    <div className="ha-build">
      {id === 'sls' && <p className="af-note">This rocket flies Around the Moon, and its flag stands on the Moon.</p>}
      <button onClick={() => { setAll(); setDone(`${spec ? 'All rockets' : 'The rover, the robot and the suit'} look like this now, also in the missions.`); }}>{spec ? 'Use on all rockets' : 'Use on rover, robot and suit'}</button>
      <p role="status" className="af-note">{done}</p>
      {id === 'own' && field('Name of the rocket', 'name', 'Your rocket')}
      {field(spec ? 'Words on the first stage' : 'Your words', 'text', 'Anything you like')}
      <fieldset>
        {word && word !== look.text && <button onClick={() => put({ text: word })}>Write {word}</button>}
        {spec && <button aria-pressed={!look.sideways} onClick={() => put({ sideways: false })}>Letters stacked</button>}
        {spec && <button aria-pressed={look.sideways} onClick={() => put({ sideways: true })}>On its side</button>}
      </fieldset>
      {spec && field('Words on the second stage', 'small', 'For example its number')}
      <label>Flag: {flag?.name ?? 'none'}<input type="search" value={find} placeholder="Find a country" onChange={(e) => setFind(e.target.value)} /></label>
      <div className="ha-flags" role="group" aria-label="Flags">
        <button aria-pressed={!flag} onClick={() => put({ flag: '', pattern: look.pattern === 'flag' ? 'none' : look.pattern })}>None</button>
        {found.map((f) => <button key={f.id} title={f.name} aria-label={f.name} aria-pressed={f.id === look.flag} onClick={() => put({ flag: f.id })}><img src={flagFile(f.id)} alt="" loading="lazy" width={Math.round(22 * f.ratio)} height={22} /></button>)}
      </div>
      {!found.length && <p className="af-note">No country by that name. Try its English name.</p>}
      <fieldset>
        <legend>Colour of</legend>
        {tints.map(([k, name]) => <button key={k} aria-pressed={tint === k} onClick={() => setTint(k)}>{name}</button>)}
      </fieldset>
      <fieldset>
        {tint !== 'accent' && <button aria-pressed={look[tint] < 0} onClick={() => put({ [tint]: -1 })}>{tint === 'letters' ? 'Black or white' : 'Original'}</button>}
        {COLORS.map(([name, c]) => <button key={c} className="ha-paint" title={name} aria-label={name} aria-pressed={look[tint] === c} style={{ background: hex(c) }} onClick={() => put({ [tint]: c })} />)}
        <label className="ha-any">Any<input type="color" value={hex(Math.max(0, look[tint]))} onChange={(e) => put({ [tint]: parseInt(e.target.value.slice(1), 16) })} /></label>
      </fieldset>
      {spec && choices('Pattern', 'pattern', PATTERNS)}
      {spec && choices('Badge', 'emblem', EMBLEMS)}
      {id !== 'suit' && choices('Finish', 'finish', FINISHES)}
      <fieldset>
        <button onClick={() => change(randomLivery(look))}>Surprise me</button>
        <button onClick={() => change({ ...BUILT, name: look.name })}>Back to original</button>
        <button onClick={save}>Save picture</button>
      </fieldset>
    </div>
  );
}
