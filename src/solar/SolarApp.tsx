import { codeOf, Key } from '../game/keys';
import { useEffect, useReducer, useRef, useState } from 'react';
import '../flight/flight.css';
import './solar.css';
import { soundSynth } from '../game/audio';
import { SettingsButton } from '../game/SettingsWindow';
import { AU_KM, BODIES, between, bodyOf, FIRST_DAY, LAST_DAY, LIGHT_MINUTES_PER_AU, MOONS, placeOf, type BodyId } from '../sim/solar/system';
import { SolarScene } from './scene';

const TEXT: Record<BodyId, string> = {
  sun: 'A star. It holds 99.8% of all the mass here, and everything else falls around it.',
  mercury: 'The smallest planet and the fastest. Its day side melts lead, its night side is colder than Antarctica.',
  venus: 'Thick carbon dioxide keeps the ground at 465 °C, day and night. It turns backwards, slower than it orbits.',
  earth: 'The only place known to have life, and oceans under open sky.',
  moon: 'It always shows us the same face. Twelve people have walked on it.',
  mars: 'A cold desert with dry river beds. A good launch window opens every 26 months.',
  ceres: 'The largest thing in the asteroid belt, and still smaller than most countries are wide. It has salt and ice.',
  jupiter: 'Heavier than all other planets together. Its red storm is wider than Earth.',
  saturn: 'Its rings are ice, 270,000 km wide and mostly about ten metres thick.',
  uranus: 'It lies on its side. Each pole gets 42 years of light, then 42 years of dark.',
  neptune: 'The windiest planet, with gusts near 2,000 km/h. One trip around the Sun takes 165 years.',
  pluto: 'A small world of nitrogen ice with mountains of water ice. One spacecraft has passed it, in 2015.',
  halley: 'A lump of ice and dust 11 km wide. It spends most of its 76 years beyond Neptune and comes back in 2061.',
};
const PLAY: Partial<Record<BodyId, [string, string]>> = {
  earth: ['Launch from here', '?mission=hangar'], moon: ['Land here', '?mission=moon'],
  mercury: ['Land here', '?mission=free&world=mercury'], venus: ['Land here', '?mission=free&world=venus'], mars: ['Land here', '?mission=free&world=mars'],
  ceres: ['Land here', '?mission=free&world=ceres'], pluto: ['Land here', '?mission=free&world=pluto'],
  jupiter: ['Drop a probe', '?mission=dive&world=jupiter'], saturn: ['Drop a probe', '?mission=dive&world=saturn'],
  uranus: ['Drop a probe', '?mission=dive&world=uranus'], neptune: ['Drop a probe', '?mission=dive&world=neptune'],
};
const SPEEDS: Array<[string, number]> = [['Stop', 0], ['1 hour', 3600], ['1 day', 86_400], ['1 month', 2_629_800], ['1 year', 31_557_600]];
const num = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const span = (days: number) => (days < 2 ? `${num(days * 24, 1)} hours` : days < 1000 ? `${num(days, days < 100 ? 1 : 0)} days` : `${num(days / 365.25, days < 9000 ? 1 : 0)} years`);
const km = (v: number) => (v >= 1e9 ? `${num(v / 1e9, 2)} billion km` : v >= 1e6 ? `${num(v / 1e6, v < 1e8 ? 1 : 0)} million km` : `${num(v)} km`);
const light = (minutes: number) => (minutes < 1 ? `${num(minutes * 60, 1)} s` : minutes < 90 ? `${num(minutes)} min` : `${num(minutes / 60, 1)} hours`);

export default function SolarApp({ open }: { open: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<SolarScene | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [id, setId] = useState<BodyId | null>(BODIES.find((b) => b === open) ?? null);
  const [real, setReal] = useState(false);
  const [rate, setRate] = useState(86_400);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    soundSynth.playMusic('space');
    document.title = 'Artemis Odyssey: solar system';
    const s = new SolarScene(canvas.current!);
    s.onPick = setId;
    s.onGraphicsLost = () => setError('The graphics card ran out of memory. Close other tabs and reload.');
    setScene(s);
    const watch = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = canvas.current!;
      s.resize(w, h);
      s.room = w > 900 ? { left: 180, right: 320, bottom: 80 } : { left: 0, right: 0, bottom: h * 0.36 };
    });
    watch.observe(canvas.current!);
    const tick = window.setInterval(() => {
      if (s.time > LAST_DAY || s.time < FIRST_DAY) {
        s.time = Math.min(LAST_DAY, Math.max(FIRST_DAY, s.time));
        setRate(0);
      }
      redraw();
    }, 100);
    return () => {
      watch.disconnect();
      window.clearInterval(tick);
      s.dispose();
    };
  }, []);
  useEffect(() => {
    if (!scene) return;
    scene.go(id);
    scene.wantReal = real ? 1 : 0;
    scene.rate = rate;
  }, [scene, id, real, rate]);
  useEffect(() => {
    const step = (by: number) => setId((now) => BODIES[((now ? BODIES.indexOf(now) : by > 0 ? -1 : 0) + by + BODIES.length) % BODIES.length]);
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) step(1);
      } else if (e.code === 'ArrowRight' || codeOf(e) === 'KeyD') step(1);
      else if (e.code === 'ArrowLeft' || codeOf(e) === 'KeyA') step(-1);
      else if (codeOf(e) === 'KeyB' || e.code === 'Escape') setId(null);
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') e.preventDefault(); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const tag = (key: string) => (el: HTMLElement | null) => {
    if (el) scene?.tags.set(key, el);
    else scene?.tags.delete(key);
  };
  const time = scene?.time ?? Date.now();
  return (
    <div className="af so">
      <canvas ref={canvas} className="af-main" aria-label="Map of the solar system. Drag to turn, scroll to zoom, click a world to go there." />
      {error && <p className="af-error" role="alert">{error}</p>}
      {scene && BODIES.map((b) => <button key={b} ref={tag(b)} className="so-tag" tabIndex={-1} onClick={() => setId(b)}><i />{bodyOf(b).name}</button>)}
      {scene && MOONS.map((m) => <span key={m.name} ref={tag(m.name)} className="so-tag"><i />{m.name}</span>)}
      <nav className="so-list" aria-label="Worlds">
        <a href="/">← All missions</a>
        <SettingsButton />
        <button aria-pressed={id === null} onClick={() => setId(null)}>Whole system <Key of="B" /></button>
        {BODIES.map((b) => <button key={b} aria-pressed={b === id} onClick={() => setId(b)}>{bodyOf(b).name}</button>)}
      </nav>
      <aside className="so-card">{id ? <Card id={id} time={time} /> : (
        <>
          <h1>Solar system</h1>
          <p>Every world is where it really is on the date below. Click one to go there.</p>
          <p className="af-note">{real ? 'Distances and sizes are on one scale here. The worlds are so small that only dots and names show.' : 'Distances are squeezed and worlds enlarged, or you would see nothing. Press True scale to find out.'}</p>
        </>
      )}
      </aside>
      <div className="so-bar">
        <label className="so-date">Date <input type="date" min="1900-01-01" max="2100-01-01" value={new Date(time).toISOString().slice(0, 10)} onChange={(e) => {
          const t = Date.parse(e.target.value);
          if (scene && t >= FIRST_DAY && t <= LAST_DAY) scene.time = t;
        }} /></label>
        <button onClick={() => { if (scene) scene.time = Date.now(); setRate(0); }}>Today</button>
        <div className="so-speeds" role="group" aria-label="Time that passes each second">
          {SPEEDS.map(([name, r]) => <button key={name} aria-pressed={r === rate} onClick={() => setRate(r)}>{name}</button>)}
          <span>each second</span>
        </div>
        <button aria-pressed={real} onClick={() => setReal(!real)}>True scale</button>
        <button className="af-go" onClick={() => setId((now) => BODIES[(now ? BODIES.indexOf(now) + 1 : 0) % BODIES.length])}>Next world <kbd>Space</kbd></button>
      </div>
    </div>
  );
}

function Card({ id, time }: { id: BodyId; time: number }) {
  const b = bodyOf(id);
  const here = placeOf(id, time);
  const earth = placeOf('earth', time).at;
  const away = between(here.at, earth);
  const fromSun = between(here.at, [0, 0, 0]);
  const day = Math.abs(b.siderealRotationPeriodS) / 86_400;
  const rows: Array<[string, string]> = [
    ['Width', `${num((b.volumetricMeanRadiusM * 2) / 1000)} km`],
    ...(id === 'halley' ? [] : [['Gravity', `${num(b.surfaceGravityMs2 / 9.80665, 2)} g`] as [string, string]]),
    ['Turns once in', span(day)],
    ...(id === 'sun' ? [] : [[id === 'moon' ? 'Around Earth in' : 'Year', span(b.siderealOrbitPeriodS / 86_400)], [id === 'moon' ? 'Speed around the Sun' : 'Speed now', `${num(here.speed, 1)} km/s`], ['From the Sun now', km(fromSun * AU_KM)]] as Array<[string, string]>),
    ...(id === 'earth' ? [] : [['From Earth now', km(away * AU_KM)], ['A radio call takes', light(away * LIGHT_MINUTES_PER_AU)]] as Array<[string, string]>),
  ];
  const play = PLAY[id];
  return (
    <>
      <h1>{b.name}</h1>
      <p>{TEXT[id]}</p>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {MOONS.some((m) => m.parent === id) && <p className="af-note">Its largest moons keep their real pace. Where each one stands today is not exact.</p>}
      {play && <a className="af-go" href={play[1]}>{play[0]}</a>}
    </>
  );
}
