import { LevelPicker, limits } from '../game/level';
import { Key, KeyName } from '../game/keys';
import { useEffect, useState } from 'react';
import { MenuKeys } from '../game/SettingsWindow';
import { PhotoBar } from '../game/PhotoBar';
import { useEngine } from '../game/useEngine';
import { loadSaved } from '../moon/store';
import '../flight/flight.css';
import '../moon/moon.css';
import { clamp } from '../sim/artemis2/constants';
import { type Docking, type DockStep } from '../sim/dock/docking';
import { DockEngine } from './engine';
import type { Place } from './scene';
import { Frame, Hold, Read, Report } from './parts';
import './dock.css';

interface Text { title: string; goal: string; cadet: string; engineer: string; why: string }
const FLY = '{W} closer, {S} back, {A} left, {D} right, {R} up, {F} down. Nothing stops you but a push the other way.';
type Texts = Record<Exclude<DockStep, 'done'>, Text>;
const LANDER: Texts = {
  far: {
    title: 'Meet the lander', goal: 'It waits 120 metres ahead, 400 km above Earth.', cadet: 'Press SPACE to start.', engineer: 'SPACE starts the approach.',
    why: 'Before anyone lands on the Moon again, Orion and a lander have to prove near Earth that they can join.',
  },
  approach: {
    title: 'Close in', goal: 'Fly to 20 metres and stop there.', cadet: 'The computer flies. SPACE makes time run faster.', engineer: FLY,
    why: 'Speeding up in orbit also lifts you, and slowing down drops you. That is why Orion drifts upward as it closes in.',
  },
  hold: {
    title: 'Hold at 20 metres', goal: 'Look through the docking camera. The dot must sit in the middle.', cadet: '{C} changes the camera. Press SPACE to go on.', engineer: '{C} changes the camera. SPACE, or simply fly on.',
    why: 'Crews always stop here. Backing away is still easy, and the lasers get a clear view of the port.',
  },
  final: {
    title: 'Dock', goal: 'Touch the ring at [slow] to [fast] cm/s, less than [off] cm off centre.', cadet: 'The computer flies. Help with {W} {A} {S} {D} {R} {F} if you like.', engineer: FLY,
    why: 'Too slow and the latches do not catch. Too fast and 45 tonnes of metal bounce or bend.',
  },
  latch: { title: 'Contact', goal: 'The ring soaks up the last motion, then hooks pull tight.', cadet: '', engineer: '', why: 'The docking standard is shared between countries, so any craft with this ring fits any other.' },
  docked: { title: 'Docked', goal: 'The tunnel is filling with air.', cadet: 'Press SPACE to open the hatch.', engineer: 'SPACE opens the hatch.', why: 'Pressure must be equal on both sides, or the hatch cannot be moved by hand.' },
  inside: { title: 'The lander works', goal: 'Everything has been tested. Time to go home.', cadet: 'Press SPACE to undock.', engineer: 'SPACE undocks.', why: 'Life support, docking and engines are tried a few hundred kilometres up, where home is an hour away and not three days.' },
  leave: { title: 'Back away', goal: 'Drift clear of the lander.', cadet: 'Nothing to press.', engineer: 'The computer flies this part.', why: 'Orion leaves slowly so that its exhaust does not hit the lander.' },
};
const STATION: Texts = {
  far: {
    title: 'Fly to the station', goal: 'It waits 200 metres away, 400 km above Earth.', cadet: 'Press SPACE to start.', engineer: 'SPACE starts the approach.',
    why: 'You are in front of the station, on the same orbit. Capsules always stop here and wait until the station says go.',
  },
  approach: {
    title: 'Close in', goal: 'Fly to 20 metres and stop there.', cadet: 'The computer flies. SPACE makes time run faster.', engineer: FLY,
    why: 'You fly ahead of the station, so to reach it you slow down. That drops you to a lower orbit: watch the capsule sink, and push up against it.',
  },
  hold: {
    title: 'Hold at 20 metres', goal: 'Look through the docking camera. The white cross must sit in the middle.', cadet: '{C} changes the camera. Press SPACE to go on.', engineer: '{C} changes the camera. SPACE, or simply fly on.',
    why: 'The last place to stop and check. If anything looks wrong, the capsule backs away.',
  },
  final: {
    title: 'Dock', goal: 'Touch the ring at [slow] to [fast] cm/s, less than [off] cm off centre.', cadet: 'The computer flies. Help with {W} {A} {S} {D} {R} {F} if you like.', engineer: FLY,
    why: 'The station weighs over 400 tonnes and people live in it. Nobody wants a hard knock, so the last metres take minutes.',
  },
  latch: { title: 'Contact', goal: 'The ring soaks up the last motion, then hooks pull tight.', cadet: '', engineer: '', why: 'Soft springs catch the capsule first. Then twelve hooks pull the two rings together until no air can escape.' },
  docked: { title: 'Docked', goal: 'The crew checks that no air leaks out.', cadet: 'Press SPACE to open the hatch.', engineer: 'SPACE opens the hatch.', why: 'Pressure must be equal on both sides, or the hatch cannot be moved by hand.' },
  inside: { title: 'The window to Earth', goal: 'Drag the mouse and look around. The Sun rises and sets here 16 times a day.', cadet: 'Press SPACE to go home.', engineer: 'SPACE undocks.', why: 'This bay of seven windows is called the Cupola. The crew uses it to steer the robot arm, and spends its free time here. In this view the Earth turns seven times faster than it really does.' },
  leave: { title: 'Back away', goal: 'Drift clear of the station.', cadet: 'Nothing to press.', engineer: 'The computer flies this part.', why: 'The capsule leaves slowly so that its exhaust does not hit the solar wings.' },
};
/** Everything the two meetings say differently. */
const PLACES = {
  dock: {
    texts: LANDER, tab: 'Artemis Odyssey: docking', view: 'Orion and the lander above Earth', title: 'Dock in orbit',
    lead: 'Bring Orion to a Moon lander above Earth and join them, ring to ring. The last rehearsal before a landing.',
    note: 'Based on NASA’s plan to test docking near Earth in 2027. Distances and timing are a scenario. Not a NASA product.',
    done: 'Rehearsal complete', end: 'Orion and the lander joined, shared air and power, and parted again. The next step is the Moon.',
    crash: ['Orion hit the lander', 'Both hulls are damaged and the crew must go home.'], next: { href: '?mission=moon', name: 'Next: land on the Moon' },
  },
  iss: {
    texts: STATION, tab: 'Artemis Odyssey: space station', view: 'A crew capsule and the International Space Station above Earth', title: 'Space station',
    lead: 'Dock your capsule to the International Space Station, 400 km up, then look at Earth from its big window.',
    note: 'Station model by NASA. The capsule is drawn after Crew Dragon and wears the paint of your Falcon 9. Distances and timing are a scenario. Not a NASA product.',
    done: 'Welcome back', end: 'You docked, lived aboard for eight days and left the station as you found it.',
    crash: ['The capsule hit the station', 'Air is leaking and the crew has to close the hatches.'], next: { href: '?mission=dock', name: 'Next: dock Orion to a lander' },
  },
};

export default function DockApp({ place }: { place: Place }) {
  const { canvas, engine } = useEngine((c, redraw) => new DockEngine(c, redraw, place), null);
  useEffect(() => { document.title = PLACES[place].tab; }, [place]);
  return (
    <main className={`af ${engine?.ready ? '' : 'af-wait'}`}>
      <canvas role="img" ref={canvas} className="af-main" aria-label={PLACES[place].view} />
      {engine?.error && <p className="af-error" role="alert">{engine.error}</p>}
      {(!engine || engine.screen === 'title') && <Title engine={engine} place={place} />}
      {engine?.screen === 'flight' && engine.mission.step !== 'done' && (engine.scene.photo.on ? <PhotoBar photo={engine.scene.photo} /> : <Hud engine={engine} step={engine.mission.step} />)}
      {engine?.screen === 'debrief' && <Debrief engine={engine} />}
      {engine?.curtain && <div className="am-curtain" role="status"><p>{engine.curtain}</p></div>}
    </main>
  );
}

function Title({ engine, place }: { engine: DockEngine | null; place: Place }) {
  const [{ best }] = useState(() => loadSaved(place));
  const { title, lead, note } = PLACES[place];
  return (
    <section className="af-title">
      <h1>{title}</h1>
      <p className="af-lead">{lead}</p>
      <div className="af-choices">
        <button className="af-choice af-primary" disabled={!engine?.ready} onClick={() => engine!.start('cadet')}>
          <b>Cadet</b><span>The computer flies, you give the orders{best.cadet !== undefined && `. Best ${best.cadet}`}</span>
        </button>
        <button className="af-choice" disabled={!engine?.ready} onClick={() => engine!.start('engineer')}>
          <b>Engineer</b><span>You fly every metre by hand{best.engineer !== undefined && `. Best ${best.engineer}`}</span>
        </button>
      </div>
      <LevelPicker fact={(r) => limits('The ring catches you at [slow] to [fast] cm/s, up to [off] cm off centre.', r)} />
      {!engine?.ready && !engine?.error && <p className="af-note" role="status">Loading the spacecraft…</p>}
      <details className="af-tools"><summary>Controls</summary><DockKeys /></details>
      <p className="af-note">{note}</p>
    </section>
  );
}
function DockKeys() {
  return (
    <dl className="af-keys">
      <dt><kbd>Space</kbd></dt><dd>The next order, or skip ahead</dd>
      <dt><Key of="W" /> <Key of="S" /></dt><dd>Closer, back</dd>
      <dt><Key of="A" /> <Key of="D" /></dt><dd>Left, right</dd>
      <dt><Key of="R" /> <Key of="F" /></dt><dd>Up, down</dd>
      <dt><Key of="C" /></dt><dd>Docking camera</dd>
      <dt><kbd>Shift</kbd></dt><dd>Look with the mouse without holding a button. Press again to free it</dd>
      <MenuKeys />
    </dl>
  );
}

function Hud({ engine, step }: { engine: DockEngine; step: Exclude<DockStep, 'done'> }) {
  const m = engine.mission;
  const t = PLACES[engine.place].texts[step];
  const close = m.v[0];
  const fast = m.free && close > m.limit * 1.25 + 0.03;
  const panel = (
    <>
      <div className="af-reads">
        <Read label="Distance" value={step === 'docked' || step === 'inside' ? 'docked' : `${m.gap.toFixed(m.gap < 10 ? 2 : 1)} m`} />
        <Read label={close < -0.005 ? 'Backing away' : 'Closing'} value={`${(Math.abs(close) * 100).toFixed(0)} cm/s`} alert={fast} />
        {m.free && <Read label="Safe up to" value={`${(m.limit * 100).toFixed(0)} cm/s`} />}
        <Read label="Off centre" value={m.offset < 1 ? `${(m.offset * 100).toFixed(0)} cm` : `${m.offset.toFixed(1)} m`} alert={m.gap < 5 && m.offset > m.rules.dock.offset} />
      </div>
      {m.free && (
        <div className="am-keys">
          <Hold engine={engine} k="KeyA"><KeyName of="A" /></Hold>
          <div><Hold engine={engine} k="KeyW"><KeyName of="W" /></Hold><Hold engine={engine} k="KeyS"><KeyName of="S" /></Hold></div>
          <Hold engine={engine} k="KeyD"><KeyName of="D" /></Hold>
          <div><Hold engine={engine} k="KeyR"><KeyName of="R" /></Hold><Hold engine={engine} k="KeyF"><KeyName of="F" /></Hold></div>
        </div>
      )}
      {(step !== 'inside' || engine.place === 'dock') && <button className="am-extra" aria-pressed={engine.scene.inside} onClick={() => engine.toggleView()}>Docking camera <Key of="C" /></button>}
    </>
  );
  return (
    <Frame engine={engine} text={{ ...t, goal: limits(t.goal, m.rules), how: m.assist === 'cadet' ? t.cadet : t.engineer }} alert={fast ? 'Too fast for this distance. Hold {S}' : null}
      keys={<DockKeys />} restart={() => engine.start(m.assist)} leave={() => engine.title()} panel={panel}>
      {(m.free || step === 'latch') && <Cross m={m} />}
    </Frame>
  );
}

/** Where the port lies as seen from the craft: fly toward the dot. The line shows where Orion is drifting. */
function Cross({ m }: { m: Docking }) {
  const scale = (v: number) => Math.sign(v) * 44 * Math.min(1, Math.sqrt(Math.abs(v) / 8));
  const [x, y] = [scale(-m.p[2]), scale(m.p[1])];
  const [vx, vy] = [clamp(m.v[2] * 120, -40, 40), clamp(-m.v[1] * 120, -40, 40)];
  const good = m.offset < m.rules.dock.offset;
  return (
    <figure className="ad-cross">
      <svg viewBox="-50 -50 100 100" role="img" aria-label={`Port is ${m.offset.toFixed(2)} metres off centre`}>
        <circle r="46" /><circle r={scale(m.rules.dock.offset)} className="catch" /><path d="M-46 0H46M0 -46V46" />
        <line x2={vx} y2={vy} className="drift" />
        <circle cx={x} cy={y} r="4" className={good ? 'dot good' : 'dot'} />
      </svg>
      <figcaption>Fly toward the dot</figcaption>
    </figure>
  );
}
function Debrief({ engine }: { engine: DockEngine }) {
  const m = engine.mission;
  const r = m.result!;
  const { done, end, crash, next } = PLACES[engine.place];
  const actions = (
    <>
      <button className="af-go" onClick={() => engine.start(m.assist)}>Fly it again</button>
      <button className="af-quiet" onClick={() => engine.title()}>Title</button>
      {r.success && <a href={next.href}>{next.name}</a>}
    </>
  );
  return (
    <Report title={r.success ? done : 'Collision'} on={m.rules} lost={!r.success} rows={r.rows} score={r.score} actions={actions}>
      {r.success ? <p>{end}</p> : (
        <>
          <p>{crash[0]} at {(m.contact!.speed * 100).toFixed(0)} cm/s. {crash[1]}</p>
          <p className="af-next"><b>Next time</b> Stay under the speed the panel calls safe, and start braking early.</p>
        </>
      )}
    </Report>
  );
}
