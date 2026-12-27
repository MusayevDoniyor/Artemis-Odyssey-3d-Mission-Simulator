import { Flown, LevelPicker, limits } from '../game/level';
import { Key } from '../game/keys';
import { lazy, Suspense, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { PhotoBar } from '../game/PhotoBar';
import { LOSSES, STEPS } from './content';
import { Controls } from './Controls';
import type { Engine } from './engine';
import { loadSaved } from '../moon/store';
import { loadSaved as loadFlight } from './store';
import './flight.css';

// The menu shows at once; the 3D engine and the instruments follow on their own.
const engineFile = import('./engine');
const hudFile = import('./Hud');
const Hud = lazy(() => hudFile.then(({ Hud }) => ({ default: Hud })));

export default function FlightApp() {
  const gl = useRef<HTMLCanvasElement>(null);
  const map = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let e: Engine | null = null;
    let gone = false;
    const watch = new ResizeObserver(() => {
      if (gl.current) e?.scene.resize(gl.current.clientWidth, gl.current.clientHeight);
    });
    engineFile.then(({ Engine }) => {
      if (gone) return;
      e = new Engine(gl.current!, map.current!, redraw);
      setEngine(e);
      watch.observe(gl.current!);
    }).catch(() => setFailed(true));
    const wheel = (ev: WheelEvent) => {
      ev.preventDefault();
      if (e) e.map.zoom = Math.min(400, Math.max(0.5, e.map.zoom * Math.exp(-ev.deltaY * 0.0012)));
    };
    const canvas = map.current!;
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      gone = true;
      watch.disconnect();
      canvas.removeEventListener('wheel', wheel);
      e?.dispose();
    };
  }, []);

  const inOrbit = !!engine && engine.screen === 'flight' && engine.mission.phase === 'orbit';
  const debrief = engine?.screen === 'debrief';
  const photo = engine?.scene.photo.on ? engine.scene.photo : null;
  const main = photo ? 'ship' : debrief && engine.mission.flight ? 'map' : inOrbit ? engine.view : 'ship';
  const showBoth = inOrbit && !photo;
  const title = !engine || engine.screen === 'title';

  return (
    <main className={`af ${engine?.ready ? '' : 'af-wait'}`} ref={stage}>
      {title && <img className="af-poster" src="/assets/posters/home.webp" alt="" />}
      <canvas role="img" ref={gl} className={main === 'ship' ? 'af-main' : showBoth ? 'af-inset' : 'af-hidden'} aria-label="Spacecraft view" />
      <canvas role="img" ref={map} className={main === 'map' ? 'af-main' : showBoth ? 'af-inset' : 'af-hidden'} aria-label="Orbit map" />
      {showBoth && (
        <button className="af-swap" onClick={() => engine.toggleView()}>
          {engine.view === 'ship' ? 'Open map' : 'Open spacecraft view'} <Key of="M" />
        </button>
      )}
      {engine?.error && <p className="af-error" role="alert">{engine.error}</p>}
      {failed && <p className="af-error" role="alert">The game could not be loaded. Check your connection and reload the page.</p>}
      {title && <Title engine={engine} />}
      {engine?.screen === 'briefing' && <Briefing engine={engine} />}
      {engine?.screen === 'flight' && engine.mission.phase !== 'done' && (photo ? <PhotoBar photo={photo} /> : <Suspense><Hud engine={engine} /></Suspense>)}
      {debrief && <Debrief engine={engine} />}
    </main>
  );
}

/** Every mission, in the order they build on each other. None is locked. */
const MISSIONS = [
  { key: 'dock', href: '?mission=dock', name: 'Dock in orbit', text: 'Artemis III. Join Orion and a Moon lander above Earth' },
  { key: 'iss', href: '?mission=iss', name: 'Space station', text: 'Dock a capsule to the ISS and look at Earth from its window' },
  { key: 'moon', href: '?mission=moon', name: 'Land on the Moon', text: 'Artemis IV. Land near the south pole and drive a rover' },
  { key: 'mars', href: '?mission=mars', name: 'Mars', text: 'Land Perseverance and look for signs of old life' },
  { key: 'free', href: '?mission=free', name: 'Free flight', text: 'Go to any world and land where you like' },
] as const;
/** Places to look around and learn; nothing to win. */
const PLACES = [
  { href: '?mission=hangar', name: 'Hangar', text: 'Paint a rocket with your flag and name, build your own, take it apart' },
  { href: '?mission=solar', name: 'Solar system', text: 'Every planet where it is today. Fly to one and look around' },
];

function Title({ engine }: { engine: Engine | null }) {
  const [{ best, checkpoint }] = useState(loadFlight);
  const ready = !!engine?.ready;
  const [pilot, setPilot] = useState(false);
  if (pilot) {
    return (
      <>
        <button className="gs-back" onClick={() => setPilot(false)}>← All missions</button>
        <section className="af-title">
          <h1>Around the Moon</h1>
          <p className="af-lead">Fly four astronauts around the Moon and bring them home. Real rocket, real distances, real gravity.</p>
          <div className="af-choices">
            {checkpoint && (
              <button className="af-choice af-primary" disabled={!ready} onClick={() => engine!.resume(checkpoint)}>
                <b>Continue</b>
                <span>{checkpoint.label}</span>
              </button>
            )}
            <button className={`af-choice ${checkpoint ? '' : 'af-primary'}`} disabled={!ready} onClick={() => engine!.brief('cadet')}>
              <b>Cadet</b>
              <span>Guidance marks, hints, automatic engine cutoff{best.cadet !== undefined && `. Best ${best.cadet}`}</span>
            </button>
            <button className="af-choice" disabled={!ready} onClick={() => engine!.brief('engineer')}>
              <b>Engineer</b>
              <span>Instruments only. You point, you time, you cut off{best.engineer !== undefined && `. Best ${best.engineer}`}</span>
            </button>
          </div>
          <LevelPicker fact={(r) => `The crew bears ${r.entryG} g on the way home.`} />
          {!ready && !engine?.error && <p className="af-note" role="status">Loading the vehicle…</p>}
        </section>
      </>
    );
  }
  const top = Math.max(best.cadet ?? 0, best.engineer ?? 0);
  return (
    <section className="af-title af-home">
      <h1>Artemis Odyssey</h1>
      <p className="af-lead">Real rockets, real distances, real gravity. Start at the top or go anywhere.</p>
      <div className="af-choices">
        <button className="af-choice af-primary" onClick={() => setPilot(true)}>
          <b>Around the Moon</b>
          <span>Artemis II. Launch, loop behind the Moon, come home{state(top, checkpoint?.label)}</span>
        </button>
        {MISSIONS.map((m) => {
          const saved = loadSaved(m.key);
          return (
            <a key={m.key} className="af-choice" href={m.href}>
              <b>{m.name}</b>
              <span>{m.text}{m.key === 'free' ? saved.visited.length > 0 && `. Worlds visited: ${saved.visited.length}` : state(Math.max(saved.best.cadet ?? 0, saved.best.engineer ?? 0), saved.checkpoint?.label)}</span>
            </a>
          );
        })}
        {PLACES.map((p) => <a key={p.name} className="af-choice" href={p.href}><b>{p.name}</b><span>{p.text}</span></a>)}
      </div>
      <p className="af-note">
        Uses NASA models and maps. Not a NASA product. <a href="?legacy=1">The earlier game</a>
      </p>
    </section>
  );
}
const state = (best: number, stop?: string) => (stop ? `. Saved: ${stop}` : best > 0 ? `. Best ${best}` : '');

function Briefing({ engine }: { engine: Engine }) {
  const start = useCallback(() => engine.fly(), [engine]);
  const legs: Array<[string, string]> = [
    ['8 min', 'Climb to orbit without breaking the rocket'],
    ['1 day', 'Stretch the orbit to 70,000 km'],
    ['3 days', 'Coast out and loop behind the Moon, without landing'],
    ['6 days', 'Fall home into a corridor 22 km wide'],
    ['13 min', 'Enter at 11 km/s and splash down'],
  ];
  return (
    <section className="af-sheet">
      <section>
        <h2>Artemis II</h2>
        <svg viewBox="0 0 640 210" className="af-profile" role="img" aria-label="Flight path: a loop around Earth, out behind the Moon and back">
          <circle cx="92" cy="112" r="19" className="fill" />
          <ellipse cx="124" cy="112" rx="64" ry="36" />
          <path d="M70 112 C 90 30, 380 10, 520 62 C 606 94, 606 128, 520 152 C 380 194, 170 206, 92 131" className="signal" />
          <circle cx="545" cy="106" r="7" className="fill" />
          <text x="92" y="66" textAnchor="middle">Earth</text>
          <text x="545" y="132" textAnchor="middle">Moon</text>
          <text x="300" y="112" textAnchor="middle">384,400 km</text>
        </svg>
        <ol className="af-legs">
          {legs.map(([time, text]) => (
            <li key={text}><span>{time}</span>{text}</li>
          ))}
        </ol>
      </section>
      <section>
        <h3>Controls</h3>
        <Controls />
        {engine.mission.assist === 'cadet' && <p>Orange always means: do this now.</p>}
        <p className="af-note">The real flight launched on 1 April 2026 and took nine days. The storm in this one is a scenario. So are the exact dates. The physics is not.</p>
        <button className="af-go" onClick={start} autoFocus>Go to the pad</button>
        <button className="af-quiet" onClick={() => engine.title()}>Back</button>
      </section>
    </section>
  );
}

function Debrief({ engine }: { engine: Engine }) {
  const m = engine.mission;
  const r = m.result!;
  const loss = r.cause ? LOSSES[r.cause] : null;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    engine.covered = panel.current?.offsetWidth ?? 0;
    panel.current?.focus();
    return () => { engine.covered = 0; };
  }, [engine]);
  const days = m.time / 86_400;
  return (
    <section className="af-debrief" ref={panel} tabIndex={-1}>
      <h2>{loss ? loss.title : 'Home safe'}</h2>
      {loss ? (
        <>
          <p>{limits(loss.text, m.rules)}</p>
          {!m.flight && m.ascent.lasAttached && r.cause !== 'suborbital' && <p>The abort tower fired and pulled the crew clear.</p>}
          <p className="af-next"><b>Next time</b> {limits(loss.next, m.rules)}</p>
        </>
      ) : (
        <p>
          Four people went around the Moon and came back in {days.toFixed(1)} days. The capsule met the air at{' '}
          {(m.entry!.entrySpeed / 1000).toFixed(2)} km/s and its shield took {(m.entry!.maxHeat / 1e6).toFixed(1)} MW on every square metre.
        </p>
      )}
      {r.rows.length > 0 && (
        <table>
          <tbody>
            {r.rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.value}</td>
                <td className="num">{row.points}<i>/{row.max}</i></td>
              </tr>
            ))}
            {m.houstonCalls > 0 && (
              <tr><th scope="row">Houston solutions</th><td>{m.houstonCalls}</td><td className="num">−{m.houstonCalls * 2}</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr><th scope="row" colSpan={2}>Score</th><td className="num">{r.score}</td></tr>
          </tfoot>
        </table>
      )}
      {!loss && <p className="af-note">{STEPS.return.why}</p>}
      <Flown on={m.rules} lost={!!loss} />
      <div className="af-row">
        {loss && engine.retry && (
          <button className="af-go" onClick={() => engine.resume(engine.retry!)}>Retry from {engine.retry.label.toLowerCase()}</button>
        )}
        <button className={loss && engine.retry ? 'af-quiet' : 'af-go'} onClick={() => { engine.brief(m.assist); engine.fly(); }}>Fly from the pad</button>
        <button className="af-quiet" onClick={() => engine.title()}>Title</button>
      </div>
    </section>
  );
}
