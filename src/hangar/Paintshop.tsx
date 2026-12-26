import { useMemo, useState } from 'react';
import type { RocketSpec } from '../sim/rocket/spec';
import { drawFlag, FLAGS, flagOf } from './flags';
import { builtLivery, COLORS, EMBLEMS, FINISHES, PATTERNS, randomLivery, TEXT_MAX, type Livery, type Tint } from './livery';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const nice = (s: string) => s[0].toUpperCase() + s.slice(1);
/** Small pictures of all flags, drawn once. */
function useFlagPictures(): Map<string, string> {
  return useMemo(() => new Map(FLAGS.map((f) => {
    const c = document.createElement('canvas');
    c.height = 44;
    c.width = Math.round((44 * f.w) / f.h);
    drawFlag(c.getContext('2d')!, f, 0, 0, c.width, c.height);
    return [f.id, c.toDataURL()];
  })), []);
}

/** Everything about a rocket that is only paint. */
export function Paintshop({ spec, look, set, setAll, save }: { spec: RocketSpec; look: Livery; set: (l: Livery) => void; setAll: () => void; save: () => void }) {
  const pictures = useFlagPictures();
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
  const word = (flag?.short ?? flag?.name ?? '').toUpperCase().slice(0, TEXT_MAX);
  const tints: Array<[Tint, string]> = [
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
      {spec.id === 'sls' && <p className="af-note">This rocket flies Around the Moon, and its flag stands on the Moon.</p>}
      <button onClick={() => { setAll(); setDone('All rockets look like this now, also in the missions.'); }}>Use on all rockets</button>
      <p role="status" className="af-note">{done}</p>
      {spec.id === 'own' && field('Name of the rocket', 'name', 'Your rocket')}
      {field('Words on the first stage', 'text', 'Anything you like')}
      <fieldset>
        {word && word !== look.text && <button onClick={() => put({ text: word })}>Write {word}</button>}
        <button aria-pressed={!look.sideways} onClick={() => put({ sideways: false })}>Letters stacked</button>
        <button aria-pressed={look.sideways} onClick={() => put({ sideways: true })}>On its side</button>
      </fieldset>
      {field('Words on the second stage', 'small', 'For example its number')}
      <label>Flag: {flag?.name ?? 'none'}<input type="search" value={find} placeholder="Find a country" onChange={(e) => setFind(e.target.value)} /></label>
      <div className="ha-flags" role="group" aria-label="Flags">
        <button aria-pressed={!flag} onClick={() => put({ flag: '', pattern: look.pattern === 'flag' ? 'none' : look.pattern })}>None</button>
        {found.map((f) => <button key={f.id} title={f.name} aria-label={f.name} aria-pressed={f.id === look.flag} onClick={() => put({ flag: f.id })}><img src={pictures.get(f.id)} alt="" /></button>)}
      </div>
      {!found.length && <p className="af-note">Not here. Flags with a detailed coat of arms are left out.</p>}
      <fieldset>
        <legend>Colour of</legend>
        {tints.map(([k, name]) => <button key={k} aria-pressed={tint === k} onClick={() => setTint(k)}>{name}</button>)}
      </fieldset>
      <fieldset>
        {tint !== 'accent' && <button aria-pressed={look[tint] < 0} onClick={() => put({ [tint]: -1 })}>{tint === 'letters' ? 'Black or white' : 'Original'}</button>}
        {COLORS.map(([name, c]) => <button key={c} className="ha-paint" title={name} aria-label={name} aria-pressed={look[tint] === c} style={{ background: hex(c) }} onClick={() => put({ [tint]: c })} />)}
        <label className="ha-any">Any<input type="color" value={hex(Math.max(0, look[tint]))} onChange={(e) => put({ [tint]: parseInt(e.target.value.slice(1), 16) })} /></label>
      </fieldset>
      {choices('Pattern', 'pattern', PATTERNS)}
      {choices('Badge', 'emblem', EMBLEMS)}
      {choices('Finish', 'finish', FINISHES)}
      <fieldset>
        <button onClick={() => change(randomLivery(look))}>Surprise me</button>
        <button onClick={() => change({ ...builtLivery(spec.id), name: look.name })}>Back to original</button>
        <button onClick={save}>Save picture</button>
      </fieldset>
    </div>
  );
}
