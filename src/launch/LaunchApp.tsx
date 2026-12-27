import { LevelPicker } from '../game/level';
import { Key, KeyName } from '../game/keys';
import { useEffect } from 'react';
import { MenuKeys } from '../game/SettingsWindow';
import { PhotoBar } from '../game/PhotoBar';
import { useEngine } from '../game/useEngine';
import '../flight/flight.css';
import '../moon/moon.css';
import { Frame, Hold, Read, Report } from '../dock/parts';
import { bestOf, rocketById } from '../hangar/store';
import type { Failure } from '../sim/rocket/flight';
import { FAILED } from '../sim/rocket/launch';
import { deltaV, liftoffMass, ROCKETS, thrustToWeight } from '../sim/rocket/spec';
import { LaunchEngine } from './engine';

const num = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const TIPS: Record<Failure, string> = {
  weak: 'It weighs more than its engines can push. Add engines or boosters, or make the tanks smaller.',
  aero: 'In thick air keep the nose close to the direction of flight. Tilt slowly until about 40 km, or let the autopilot steer.',
  impact: 'It turned over too early or lost its push. Climb first, then lean toward the horizon.',
  empty: 'Orbit needs about 7.8 km/s sideways. Use a bigger tank, a better upper stage, or a lighter load.',
};

export default function LaunchApp({ rocket }: { rocket: string | null }) {
  const { canvas, engine } = useEngine((c, redraw) => new LaunchEngine(c, rocketById(rocket), redraw), rocket);
  useEffect(() => { document.title = `Artemis Odyssey: launch ${rocketById(rocket).name}`; }, [rocket]);
  return (
    <main className={`af ${engine?.ready ? '' : 'af-wait'}`}>
      <canvas role="img" ref={canvas} className="af-main" aria-label="Rocket on its launch pad" />
      {engine?.error && <p className="af-error" role="alert">{engine.error}</p>}
      {(!engine || engine.screen === 'title') && <Title engine={engine} rocket={rocket} />}
      {engine?.screen === 'flight' && (engine.scene.photo.on ? <PhotoBar photo={engine.scene.photo} /> : <Hud engine={engine} />)}
      {engine?.screen === 'debrief' && <Debrief engine={engine} />}
    </main>
  );
}

function Title({ engine, rocket }: { engine: LaunchEngine | null; rocket: string | null }) {
  const spec = rocketById(rocket);
  const best = bestOf(spec.id);
  const weak = thrustToWeight(spec) < 1.02;
  return (
    <section className="af-title">
      <h1>{spec.name === 'Your rocket' ? 'Launch your rocket' : `Launch ${spec.name}`}</h1>
      <p className="af-lead">{num(liftoffMass(spec) / 1000)} tonnes on the pad, {num(spec.load.mass / 1000, 1)} of them to orbit. The rest is there to get it moving.</p>
      <div className="af-choices">
        <button className="af-choice af-primary" disabled={!engine?.ready || weak} onClick={() => engine!.start()}>
          <b>Go to the pad</b><span>{weak ? FAILED.weak : `Push is ${num(thrustToWeight(spec), 2)} times its weight${best !== undefined ? `. Best ${best}` : ''}`}</span>
        </button>
        <a className="af-choice" href={`?mission=hangar&open=${spec.id}`}><b>Hangar</b><span>Paint it, take it apart, or build your own</span></a>
      </div>
      <LevelPicker fact={(r) => (r.hull === 1 ? 'Side wind breaks the rocket if you turn too fast.' : `The rocket bears ${Math.round(r.hull * 100)}% of the normal side wind.`)} />
      {!engine?.ready && !engine?.error && <p className="af-note" role="status">Rolling the rocket out…</p>}
      <details className="af-tools"><summary>Other rockets</summary>
        <p className="af-row">{[...ROCKETS.map((r) => [r.id, r.name]), ['own', 'Your own']].filter(([id]) => id !== spec.id).map(([id, name]) => <a key={id} href={`?mission=launch&rocket=${id}`}>{name}</a>)}</p>
      </details>
      <details className="af-tools"><summary>Controls</summary><Keys /></details>
      <p className="af-note">Masses and thrusts are rounded public figures{spec.rough && `; those of ${spec.name} are estimates`}. The launch site is NASA’s pad 39B for every rocket. Not a NASA product.</p>
    </section>
  );
}
function Keys() {
  return (
    <dl className="af-keys">
      <dt><kbd>Space</kbd></dt><dd>The next order, or skip ahead</dd>
      <dt><Key of="A" /> <Key of="D" /></dt><dd>Tilt back, tilt over. This takes over from the autopilot</dd>
      <dt><Key of="W" /> <Key of="S" /></dt><dd>More, less throttle</dd>
      <dt><Key of="G" /></dt><dd>Autopilot on or off</dd>
      <dt><Key of="V" /></dt><dd>Camera on the rocket</dd>
      <dt><kbd>Shift</kbd></dt><dd>Look with the mouse without holding a button</dd>
      <MenuKeys />
    </dl>
  );
}

function Hud({ engine }: { engine: LaunchEngine }) {
  const m = engine.mission;
  const f = m.flight;
  const s = m.spec.stages[f.stage];
  const text = !m.flying ? {
    title: m.count === null ? 'On the pad' : `Liftoff in ${Math.ceil(m.count)}`, goal: 'Reach an orbit 200 km up.', how: m.count === null ? 'Press SPACE to launch.' : 'The engines light at the end of the count.',
    why: 'An orbit is a fall that keeps missing the ground. Height is the small part. Speed sideways is the big one. The turning Earth already gives the first 409 m/s.',
  } : f.straps ? {
    title: 'Climb with the boosters', goal: 'They give most of the push now.', how: f.order ? 'They are empty. Press SPACE to drop them.' : 'The autopilot steers. {A} or {D} takes over.',
    why: 'Nearly all the weight is propellant. Dropping what is empty makes everything after it easier.',
  } : f.altitude < 60_000 ? {
    title: 'Through the air', goal: 'Lean over slowly toward the horizon.', how: f.order ? 'This stage is empty. Press SPACE to separate it.' : 'The autopilot steers. {A} or {D} takes over.',
    why: 'Air pushes hardest at about 12 km. The rocket keeps its nose into the wind there, or it would break.',
  } : {
    title: f.stage === m.spec.stages.length - 1 ? 'Gain speed' : 'Out of the air', goal: 'Speed sideways until the lowest point of the path is above the air.', how: f.order ? 'This stage is empty. Press SPACE to separate it.' : 'The engine stops by itself when you are in orbit.',
    why: `You need about 7.8 km/s. You have ${num(m.orbital / 1000, 1)}.`,
  };
  const danger = f.load > f.maxLoad * 0.65 ? 'Too far from the wind. Bring the nose back' : f.order ? null : f.vr < -120 && f.altitude < 90_000 && m.flying ? 'You are falling. Tilt back with {A}' : null;
  return (
    <Frame engine={engine} text={text} alert={danger} keys={<Keys />} restart={() => engine.start()} leave={() => engine.title()} panel={
      <>
        <div className="af-reads">
          <Read label="Height" value={f.altitude < 10_000 ? `${num(Math.max(0, f.altitude))} m` : `${num(f.altitude / 1000)} km`} />
          <Read label="Speed" value={`${num(m.orbital)} m/s`} />
          <Read label="Tilt" value={`${num(f.pitch)}°`} />
          <Read label="Lowest point" value={f.perigee > -1_000_000 ? `${num(f.perigee / 1000)} km` : 'underground'} />
          <div className={`af-read am-fuel ${f.prop[f.stage] / s.prop < 0.08 ? 'alert' : ''}`}><span>{s.name}</span><b>{num((f.prop[f.stage] / s.prop) * 100)}%</b><div className="af-meter"><i style={{ width: `${(f.prop[f.stage] / s.prop) * 100}%` }} /></div></div>
        </div>
        <div className="am-keys"><Hold engine={engine} k="KeyA"><KeyName of="A" /></Hold><Hold engine={engine} k="KeyD"><KeyName of="D" /></Hold></div>
        <div className="am-views">
          <button aria-pressed={m.autopilot} onClick={() => engine.toggleAutopilot()}><Key of="G" /> Autopilot</button>
          <button aria-pressed={engine.scene.first} onClick={() => engine.toggleFirst()}><Key of="V" /> Rocket camera</button>
        </div>
      </>
    } />
  );
}

function Debrief({ engine }: { engine: LaunchEngine }) {
  const m = engine.mission;
  const r = m.result!;
  const own = m.spec.id === 'own';
  const actions = (
    <>
      <button className="af-go" onClick={() => engine.start()}>Launch again</button>
      <a href={`?mission=hangar&open=${m.spec.id}`}>{own ? 'Change the rocket' : 'Back to the hangar'}</a>
      {r.success && <a href="?mission=dock">Next: dock in orbit</a>}
    </>
  );
  return (
    <Report title={r.success ? 'In orbit' : FAILED[r.failure!]} on={m.flight.rules} lost={!r.success} rows={r.rows} score={r.score} actions={actions}>
      {r.success ? <p>{num(m.spec.load.mass / 1000, 1)} tonnes are in orbit after {num(m.flight.t / 60, 1)} minutes. That is {num(m.payloadShare * 100, 1)}% of what stood on the pad.</p> : (
        <>
          <p>It got to {num(m.flight.altitude / 1000)} km and {num(m.orbital / 1000, 1)} km/s. On paper this rocket can gain {num(deltaV(m.spec) / 1000, 1)} km/s.</p>
          <p className="af-next"><b>Next time</b> {TIPS[r.failure!]}</p>
        </>
      )}
    </Report>
  );
}
