import { codeOf, Key } from '../game/keys';
import { useEffect, useReducer, useRef, useState } from 'react';
import * as THREE from 'three';
import '../flight/flight.css';
import { soundSynth } from '../game/audio';
import { savePicture } from '../game/photo';
import { SettingsButton } from '../game/SettingsWindow';
import { loadCrewModule, materials, type Mats } from '../flight/craft';
import { getSharedGLTFLoader } from '../flight/loader';
import { build, deltaV, ENGINES, heightOf, liftoffMass, LOADS, ROCKETS, TANKS, thrustToWeight, UPPER_TANKS, UPPERS, type Design, type RocketSpec } from '../sim/rocket/spec';
import { apolloExhibit, crewRoverExhibit, landerExhibit, orionExhibit, perseveranceExhibit, probeExhibit, rocketExhibit, striderExhibit, suitExhibit, type Exhibit } from './exhibits';
import { loadFlag } from './flags';
import { loadLivery, saveLivery, type Livery } from './livery';
import { freeModel, letters } from './paint';
import { Paintshop } from './Paintshop';
import { HangarScene } from './scene';
import { loadDesign, saveDesign } from './store';
import './hangar.css';

interface Item {
  id: string;
  name: string;
  about: string;
  group: string;
  make?: (k: Kit) => Exhibit | Promise<Exhibit>;
  spec?: RocketSpec;
  /** Same as `make`, for things the player can paint. */
  dress?: (k: Kit, look: Livery) => Exhibit;
  /** Page where this thing is used. */
  play?: [string, string];
}
interface Kit {
  m: Mats;
  crew: THREE.Object3D;
  suit: THREE.Object3D;
}
const ITEMS: Item[] = [
  ...ROCKETS.map((r): Item => ({ id: r.id, name: r.name, about: r.about, group: 'Rockets', spec: r })),
  { id: 'orion', name: 'Orion', about: 'Carries four people to the Moon and back.', group: 'Spacecraft', make: (k) => orionExhibit(k.m), play: ['Fly Orion', '/'] },
  { id: 'lander', name: 'Moon lander', about: 'Sixteen metres tall. Drawn after the published size and layout of Blue Moon Mark 2.', group: 'Spacecraft', make: (k) => landerExhibit(k.m), play: ['Land it', '?mission=moon'] },
  { id: 'apollo', name: 'Apollo lander', about: 'It put twelve people on the Moon between 1969 and 1972. Model by NASA.', group: 'Spacecraft', make: () => apolloExhibit(), play: ['Visit Eagle', '?mission=free&world=moon'] },
  { id: 'probe', name: 'Galileo probe', about: 'The only machine that has been inside Jupiter, in 1995. Built here after NASA’s drawing and photos.', group: 'Spacecraft', make: (k) => probeExhibit(k.m), play: ['Drop it', '?mission=dive'] },
  { id: 'rover', name: 'Crew rover', about: 'An open car for two, drawn after the plans for the Lunar Terrain Vehicle.', group: 'Rovers', dress: (k, l) => crewRoverExhibit(k.m, k.suit, l), play: ['Drive it', '?mission=moon'] },
  { id: 'robot', name: 'Walking robot', about: 'It rolls, and where wheels fail it walks. Drawn here after ATHLETE, a robot NASA tested on Earth.', group: 'Rovers', dress: (k, l) => striderExhibit(k.m, l), play: ['Drive it', '?mission=free'] },
  { id: 'perseverance', name: 'Perseverance', about: 'A robot geologist, on Mars since February 2021. Model by NASA.', group: 'Rovers', make: () => perseveranceExhibit(), play: ['Drive it', '?mission=mars'] },
  { id: 'suit', name: 'Space suit', about: 'A spacecraft for one person. Model of the Z-2 test suit by NASA.', group: 'People', dress: (k, l) => suitExhibit(k.suit, l), play: ['Walk in it', '?mission=moon'] },
];
/** Everything that shares one look when asked to: all rockets, or all that drives and walks. */
const ROCKET_IDS = [...ROCKETS.map((r) => r.id), 'own'];
const GROUND_IDS = ITEMS.filter((i) => i.dress).map((i) => i.id);
const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement && ['text', 'search'].includes(e.target.type);
const num = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Speed a rocket needs, with what gravity and air take away. */
const NEED = 9_400;

export default function HangarApp({ open }: { open: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<HangarScene | null>(null);
  const [kit, setKit] = useState<Kit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [item, setItem] = useState(open === 'own' || ITEMS.some((i) => i.id === open) ? open! : 'falcon');
  const [exhibit, setExhibit] = useState<Exhibit | null>(null);
  const [apart, setApart] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [design, setDesign] = useState(loadDesign);
  const [looks, setLooks] = useState<Record<string, Livery>>({});
  const [painting, setPainting] = useState(false);
  const [quiz, setQuiz] = useState<{ left: string[]; right: number; total: number; wrong: string | null } | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const cache = useRef(new Map<string, Exhibit>());
  const own = item === 'own';
  const it = ITEMS.find((i) => i.id === item);
  const spec = own ? build(design) : it?.spec;
  const coat = spec?.id ?? (it?.dress && it.id);
  const look = coat ? looks[coat] ?? loadLivery(coat) : undefined;
  // The driver of the rover wears the suit.
  const suit = item === 'rover' && (looks.suit ?? loadLivery('suit'));
  const paint = JSON.stringify([look, suit]);
  const shown = useRef<{ item: string; exhibit: Exhibit } | null>(null);

  useEffect(() => {
    soundSynth.playMusic('menu');
    document.title = 'Artemis Odyssey: hangar';
    const s = new HangarScene(canvas.current!);
    s.onGraphicsLost = () => setError('The graphics card ran out of memory. Close other tabs and reload.');
    setScene(s);
    let live = true;
    const m = materials();
    Promise.all([loadCrewModule(m), getSharedGLTFLoader().loadAsync('/assets/moon/z2_suit.glb'), letters()]).then(([crew, suit]) => {
      if (!live) return;
      s.setPerson(suit.scene);
      setKit({ m, crew, suit: suit.scene });
    }, () => live && setError('The models could not be loaded. Check your connection and reload the page.'));
    const fit = () => {
      if (!canvas.current) return;
      const { clientWidth: w, clientHeight: h } = canvas.current;
      s.resize(w, h);
      if (w > 900) s.setRoom(230, 330, 70, 120);
      else s.setRoom(0, 0, 110, h * 0.45);
    };
    const watch = new ResizeObserver(fit);
    watch.observe(canvas.current!);
    const tick = window.setInterval(redraw, 40);
    return () => {
      live = false;
      watch.disconnect();
      window.clearInterval(tick);
      s.dispose();
    };
  }, []);

  // Shows the chosen thing. Ready models are kept, except those that are painted and rebuilt all the time.
  useEffect(() => {
    if (!kit || !scene) return;
    let live = true;
    const show = (e: Exhibit) => {
      if (!live) return;
      const before = shown.current;
      scene.show(e, item !== 'suit' && item !== 'rover', before?.item === item);
      if (before && !cache.current.has(before.item)) freeModel(before.exhibit.root);
      shown.current = { item, exhibit: e };
      setExhibit(e);
    };
    if (look) {
      if (own) saveDesign(design);
      // Typing and dragging a colour change it many times a second; one rebuild at the end is enough.
      const wait = window.setTimeout(async () => {
        await Promise.all([loadFlag(look.flag), suit && loadFlag(suit.flag)]);
        if (live) show(spec ? rocketExhibit(kit.m, spec, kit.crew, look) : it!.dress!(kit, look));
      }, shown.current?.item === item ? 120 : 0);
      return () => {
        live = false;
        window.clearTimeout(wait);
      };
    } else {
      const ready = cache.current.get(item);
      if (ready) show(ready);
      else Promise.resolve(it!.make!(kit)).then((e) => { cache.current.set(item, e); show(e); }, () => live && setError('This model could not be loaded. Check your connection and try again.'));
    }
    return () => { live = false; };
  }, [kit, scene, item, own ? design : null, paint]);

  useEffect(() => {
    if (!scene) return;
    scene.open = apart;
    scene.close = !!look && painting && !quiz;
    scene.mark(picked);
    scene.onPick = (id) => choose(id);
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setApart((a) => (a > 0.5 ? 0 : 1));
      } else if (codeOf(e) === 'KeyB' || e.code === 'Escape') setPicked(null);
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space' && !typing(e)) e.preventDefault(); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const go = (id: string) => {
    setItem(id);
    setPicked(null);
    setQuiz(null);
  };
  const choose = (id: string | null) => {
    if (!quiz) return setPicked(id === picked ? null : id);
    if (!id || !quiz.left.length) return;
    // Two stages can each have the part that was asked for.
    const nameOf = (x: string) => exhibit!.parts.find((p) => p.id === x)!.name;
    if (nameOf(id) === nameOf(quiz.left[0])) {
      setQuiz({ ...quiz, left: quiz.left.slice(1), right: quiz.right + (quiz.wrong ? 0 : 1), wrong: null });
      setPicked(null);
    } else setQuiz({ ...quiz, wrong: id });
  };
  const repaint = (l: Livery) => {
    saveLivery(coat!, l);
    setLooks({ ...looks, [coat!]: l });
  };
  const repaintAll = () => {
    const all = Object.fromEntries((spec ? ROCKET_IDS : GROUND_IDS).map((id) => [id, { ...look!, name: (looks[id] ?? loadLivery(id)).name }]));
    for (const [id, l] of Object.entries(all)) saveLivery(id, l);
    setLooks({ ...looks, ...all });
  };
  const picture = async () => {
    const blob = await scene!.picture();
    if (blob) savePicture(blob, title);
  };
  const ask = () => {
    const ids = exhibit!.parts.filter((p) => p.ask).map((p) => p.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const left = ids.slice(0, 5);
    setQuiz({ left, right: 0, total: left.length, wrong: null });
    setPicked(null);
    setApart(1);
  };

  const part = exhibit?.parts.find((p) => p.id === picked);
  const title = own ? look!.name || 'Your rocket' : it!.name;
  const labels = scene?.labels() ?? [];
  const groups = [...new Set(ITEMS.map((i) => i.group))];
  const question = quiz?.left[0] ? exhibit?.parts.find((p) => p.id === quiz.left[0])?.ask : null;
  return (
    <main className="af ha">
      <canvas role="img" ref={canvas} className="af-main" aria-label={`Model: ${own ? 'your rocket' : it!.name}`} />
      {error && <p className="af-error" role="alert">{error}</p>}
      <h1 className="sr-only">Hangar</h1>
      <nav className="ha-list" aria-label="Models">
        <a href="/">← All missions</a>
        <SettingsButton />
        <button className="ha-own" aria-pressed={own} onClick={() => go('own')}>Build your own</button>
        {groups.map((g) => (
          <div key={g}>
            <h2>{g}</h2>
            {ITEMS.filter((i) => i.group === g).map((i) => <button key={i.id} aria-pressed={i.id === item} onClick={() => go(i.id)}>{i.name}</button>)}
          </div>
        ))}
      </nav>
      {labels.length > 0 && (
        <>
          <svg className="ha-lines" aria-hidden="true">{labels.map((l) => <line key={l.id} x1={l.x} y1={l.y} x2={l.px} y2={l.py} />)}</svg>
          {labels.map((l) => (
            <button key={l.id} className={`ha-label ${exhibit?.columns ? 'near' : ''} ${l.id === picked ? 'on' : ''} ${l.id === quiz?.wrong ? 'wrong' : ''}`} style={{ left: l.x, top: l.y }} onClick={() => choose(l.id)}>{l.name}</button>
          ))}
        </>
      )}
      <section className="ha-card" aria-label="About the model" aria-live="polite">
        {quiz ? (
          <>
            <h2>Find the part</h2>
            {question ? (
              <>
                <p className="af-how">{question}</p>
                {quiz.wrong && <p>That is the {exhibit!.parts.find((p) => p.id === quiz.wrong)!.name.toLowerCase()}. Try another one.</p>}
                <p className="af-note">Question {quiz.total - quiz.left.length + 1} of {quiz.total}. Click the part or its name.</p>
              </>
            ) : <p>{quiz.right} of {quiz.total} right at the first try.</p>}
            <button className="af-quiet" onClick={() => setQuiz(null)}>{question ? 'Stop' : 'Back to the model'}</button>
          </>
        ) : part ? (
          <>
            <h2>{part.name}</h2>
            <p>{part.text}</p>
            {part.facts && <dl>{part.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
            <button className="af-quiet" onClick={() => setPicked(null)}>Show everything <Key of="B" /></button>
          </>
        ) : (
          <>
            <h2>{title}</h2>
            {look && (
              <div className="ha-tabs">
                <button aria-pressed={!painting} onClick={() => setPainting(false)}>{own ? 'Build' : 'About'}</button>
                <button aria-pressed={painting} onClick={() => { setPainting(true); setApart(0); }}>Flag and paint</button>
              </div>
            )}
            {look && painting ? <Paintshop key={item} id={coat!} spec={spec} look={look} set={repaint} setAll={repaintAll} save={picture} /> : (
              <>
                {own ? <Builder design={design} set={setDesign} /> : <p>{it!.about}</p>}
                {spec && <Numbers spec={spec} />}
              </>
            )}
            {!spec && !(look && painting) && <p className="af-note">Click any part to learn what it does.</p>}
          </>
        )}
      </section>
      <section className="af-panel ha-bar">
        <label>Whole<input type="range" min="0" max="1" step="0.01" value={apart} aria-label="Take apart" onChange={(e) => setApart(Number(e.target.value))} />Apart</label>
        <button onClick={() => setApart(apart > 0.5 ? 0 : 1)}>{apart > 0.5 ? 'Put together' : 'Take apart'} <kbd>Space</kbd></button>
        {exhibit && <button onClick={ask} disabled={!!question}>Test yourself</button>}
        {spec ? <a className="af-action ready" href={`?mission=launch&rocket=${spec.id}`}>Launch it</a> : <a className="af-action ready" href={it!.play![1]}>{it!.play![0]}</a>}
      </section>
      {!exhibit && !error && <p className="ha-wait" role="status">Rolling the model in…</p>}
    </main>
  );
}

function Numbers({ spec }: { spec: RocketSpec }) {
  const ratio = thrustToWeight(spec);
  const dv = deltaV(spec);
  return (
    <>
      <dl>
        <div><dt>Height</dt><dd>{num(heightOf(spec))} m</dd></div>
        <div><dt>Mass at liftoff</dt><dd>{num(liftoffMass(spec) / 1000)} t</dd></div>
        <div className={ratio < 1.1 ? 'bad' : ''}><dt>Push against weight</dt><dd>{num(ratio, 2)}</dd></div>
        <div className={dv < NEED ? 'bad' : ''}><dt>Speed it can gain</dt><dd>{num(dv / 1000, 1)} km/s</dd></div>
      </dl>
      <p className={ratio < 1.1 || dv < NEED ? 'af-how' : 'af-note'}>
        {ratio < 1.02 ? 'Too heavy to leave the pad. Add engines or boosters, or shrink the tank.'
          : ratio < 1.1 ? 'It will barely climb and waste fuel holding itself up. Aim for 1.2 or more.'
            : dv < NEED ? 'Probably too little for orbit. Try a bigger tank, a better upper stage or a lighter load.'
              : `Orbit takes about ${num(NEED / 1000, 1)} km/s with the losses to gravity and air. This one has enough.`}
      </p>
    </>
  );
}

function Builder({ design, set }: { design: Design; set: (d: Design) => void }) {
  const pick = (k: keyof Design, v: number) => set({ ...design, [k]: v });
  const row = (title: string, k: keyof Design, names: string[], values = names.map((_, i) => i)) => (
    <fieldset>
      <legend>{title}</legend>
      {names.map((name, i) => <button key={name} aria-pressed={design[k] === values[i]} onClick={() => pick(k, values[i])}>{name}</button>)}
    </fieldset>
  );
  return (
    <div className="ha-build">
      {row('Load', 'load', LOADS.map((l) => `${l.name}, ${num(l.mass / 1000, l.mass % 1000 ? 1 : 0)} t`))}
      {row('First stage fuel', 'engine', ENGINES.map((e) => e.name))}
      <fieldset>
        <legend>Engines: {design.engines}</legend>
        <input type="range" min="1" max="9" value={design.engines} aria-label="Number of engines" onChange={(e) => pick('engines', Number(e.target.value))} />
      </fieldset>
      {row('First tank, tonnes', 'tank', TANKS.map(String))}
      {row('Boosters', 'straps', ['None', '2', '4', '6'], [0, 2, 4, 6])}
      {row('Second stage fuel', 'upper', UPPERS.map((e) => e.name))}
      {row('Second tank, tonnes', 'upperTank', UPPER_TANKS.map(String))}
    </div>
  );
}
