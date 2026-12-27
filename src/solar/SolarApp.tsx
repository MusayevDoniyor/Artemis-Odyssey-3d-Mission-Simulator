import { codeOf, Key } from '../game/keys';
import { useEffect, useReducer, useRef, useState } from 'react';
import '../flight/flight.css';
import './solar.css';
import { soundSynth } from '../game/audio';
import { SettingsButton } from '../game/SettingsWindow';
import { CRAFT, isCraft, SINCE, STOPS, TDRS_ORBIT, whereIs, type CraftId, type StopId } from '../sim/solar/craft';
import { AU_KM, BODIES, between, bodyOf, FIRST_DAY, LAST_DAY, LIGHT_MINUTES_PER_AU, MOONS, placeOf, type BodyId } from '../sim/solar/system';
import { SolarScene, stopName } from './scene';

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
const CRAFT_TEXT: Record<CraftId, { launched: string; text: string; size: string }> = {
  tdrs: { launched: 'April 1983', size: '17 m with its wings', text: 'One of NASA’s relay satellites. Each hangs over one place on Earth and passes on the radio of the space station and other craft.' },
  webb: { launched: '25 December 2021', size: '21 m, a tennis court', text: 'A telescope for heat. Its shield always faces the Sun, so the gold mirror stays at −230 °C and can see the first galaxies.' },
  voyager1: { launched: '5 September 1977', size: '3.7 m dish', text: 'The farthest thing people have made. It passed Jupiter and Saturn, and left the bubble of the Sun’s wind in 2012.' },
  voyager2: { launched: '20 August 1977', size: '3.7 m dish', text: 'The only craft that has been to Uranus and Neptune. It left the bubble of the Sun’s wind in 2018.' },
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
  const [id, setId] = useState<StopId | null>(STOPS.find((b) => b === open) ?? null);
  const [real, setReal] = useState(false);
  const [aboard, setAboard] = useState(false);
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
      if (!canvas.current) return;
      const { clientWidth: w, clientHeight: h } = canvas.current;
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
    scene.board(aboard);
    scene.wantReal = real ? 1 : 0;
    scene.rate = rate;
  }, [scene, id, aboard, real, rate]);
  // With large text the list is longer than the screen. The braces matter: new browsers return a promise here, which React would call as a cleanup.
  useEffect(() => { document.querySelector('.so-list [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [id]);
  useEffect(() => {
    const step = (by: number) => setId((now) => STOPS[((now ? STOPS.indexOf(now) : by > 0 ? -1 : 0) + by + STOPS.length) % STOPS.length]);
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) step(1);
      } else if (e.code === 'ArrowRight' || codeOf(e) === 'KeyD') step(1);
      else if (e.code === 'ArrowLeft' || codeOf(e) === 'KeyA') step(-1);
      else if (codeOf(e) === 'KeyV' && !e.repeat) setAboard((now) => !now);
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
    <main className={`af so ${aboard ? 'so-in' : ''}`}>
      <canvas role="img" ref={canvas} className="af-main" aria-label="Map of the solar system. Drag to turn, scroll to zoom, click a world to go there." />
      {error && <p className="af-error" role="alert">{error}</p>}
      {scene && BODIES.map((b) => <button key={b} ref={tag(b)} className="so-tag" tabIndex={-1} onClick={() => setId(b)}><i />{bodyOf(b).name}</button>)}
      {scene && CRAFT.map((c) => <button key={c} ref={tag(c)} className="so-tag so-craft" tabIndex={-1} onClick={() => setId(c)}><i />{stopName(c)}</button>)}
      {scene && MOONS.map((m) => <span key={m.name} ref={tag(m.name)} className="so-tag"><i />{m.name}</span>)}
      <nav className="so-list" aria-label="Worlds">
        <a href="/">← All missions</a>
        <SettingsButton />
        <button aria-pressed={id === null} onClick={() => setId(null)}>Whole system <Key of="B" /></button>
        {BODIES.map((b) => <button key={b} aria-pressed={b === id} onClick={() => setId(b)}>{bodyOf(b).name}</button>)}
        <h2>Spacecraft</h2>
        {CRAFT.map((c) => <button key={c} aria-pressed={c === id} onClick={() => setId(c)}>{stopName(c)}</button>)}
      </nav>
      <section className="so-card" aria-label="About this place">{id ? isCraft(id) ? <CraftCard id={id} time={time} real={real} /> : <Card id={id} time={time} /> : (
        <>
          <h1>Solar system</h1>
          <p>Every world and spacecraft is where it really is on the date below. Click one to go there.</p>
          <p className="af-note">{real ? 'Distances and sizes are on one scale here. The worlds are so small that only dots and names show.' : 'Distances are squeezed and worlds enlarged, or you would see nothing. Press True scale to find out.'}</p>
        </>
      )}
      </section>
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
        <button aria-pressed={aboard} onClick={() => setAboard(!aboard)}>Cabin <Key of="V" /></button>
        <button aria-pressed={real} onClick={() => setReal(!real)}>True scale</button>
        <button className="af-go" onClick={() => setId((now) => STOPS[(now ? STOPS.indexOf(now) + 1 : 0) % STOPS.length])}>Next stop <kbd>Space</kbd></button>
      </div>
    </main>
  );
}

function CraftCard({ id, time, real }: { id: CraftId; time: number; real: boolean }) {
  const { launched, size, text } = CRAFT_TEXT[id];
  const here = whereIs(id, time);
  const earth = placeOf('earth', time).at;
  const up = TDRS_ORBIT - bodyOf('earth').volumetricMeanRadiusM / 1000;
  const away = id === 'tdrs' ? up / AU_KM : between(here.at, earth);
  const rows: Array<[string, string]> = [
    ['Size', size], ['Launched', launched],
    ...(time < SINCE[id] ? [] : [
      [id === 'tdrs' ? 'Speed around Earth' : 'Speed now', `${num(here.speed, 1)} km/s`],
      ...(id === 'tdrs' ? [] : [['From the Sun now', km(between(here.at, [0, 0, 0]) * AU_KM)]]),
      ['From Earth now', km(away * AU_KM)], ['A radio call takes', light(away * LIGHT_MINUTES_PER_AU)],
    ] as Array<[string, string]>),
  ];
  return (
    <>
      <h1>{stopName(id)}</h1>
      <p>{text}</p>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {time < SINCE[id] ? <p className="af-note">On this date it is not in place yet. Press Today to see it.</p>
        : <p className="af-note">{id === 'tdrs' ? 'The height is real. Which part of Earth it hangs over is not exact.' : `Its place comes from NASA’s JPL${id === 'webb' ? ', smoothed to an even loop' : ''}.`}{real && ' Even in true scale it is drawn far too large, or it could not be seen.'}</p>}
    </>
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
