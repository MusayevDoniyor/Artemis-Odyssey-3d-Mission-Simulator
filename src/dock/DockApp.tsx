import { useEffect, useReducer, useRef, useState } from 'react';
import '../flight/flight.css';
import '../moon/moon.css';
import { clamp } from '../sim/artemis2/constants';
import { CATCH, type Docking, type DockStep } from '../sim/dock/docking';
import { DockEngine } from './engine';
import { Frame, Hold, Read, Report } from './parts';
import './dock.css';

interface Text { title: string; goal: string; cadet: string; engineer: string; why: string }
const FLY = 'W closer, S back, A left, D right, R up, F down. Nothing stops you but a push the other way.';
const TEXT: Record<Exclude<DockStep, 'done'>, Text> = {
  far: {
    title: 'Meet the lander', goal: 'It waits 120 metres ahead, 400 km above Earth.', cadet: 'Press SPACE to start.', engineer: 'SPACE starts the approach.',
    why: 'Before anyone lands on the Moon again, Orion and a lander have to prove near Earth that they can join.',
  },
  approach: {
    title: 'Close in', goal: 'Fly to 20 metres and stop there.', cadet: 'The computer flies. N makes time run faster.', engineer: FLY,
    why: 'Speeding up in orbit also lifts you, and slowing down drops you. That is why Orion drifts upward as it closes in.',
  },
  hold: {
    title: 'Hold at 20 metres', goal: 'Look through the docking camera. The dot must sit in the middle.', cadet: 'C changes the camera. Press SPACE to go on.', engineer: 'C changes the camera. SPACE, or simply fly on.',
    why: 'Crews always stop here. Backing away is still easy, and the lasers get a clear view of the port.',
  },
  final: {
    title: 'Dock', goal: 'Touch the ring at about 10 cm/s, less than 15 cm off centre.', cadet: 'The computer flies. Help with W A S D R F if you like.', engineer: FLY,
    why: 'Too slow and the latches do not catch. Too fast and 45 tonnes of metal bounce or bend.',
  },
  latch: { title: 'Contact', goal: 'The ring soaks up the last motion, then hooks pull tight.', cadet: '', engineer: '', why: 'The docking standard is shared between countries, so any craft with this ring fits any other.' },
  docked: { title: 'Docked', goal: 'The tunnel is filling with air.', cadet: 'Press SPACE to open the hatch.', engineer: 'SPACE opens the hatch.', why: 'Pressure must be equal on both sides, or the hatch cannot be moved by hand.' },
  inside: { title: 'The lander works', goal: 'Everything has been tested. Time to go home.', cadet: 'Press SPACE to undock.', engineer: 'SPACE undocks.', why: 'Life support, docking and engines are tried a few hundred kilometres up, where home is an hour away and not three days.' },
  leave: { title: 'Back away', goal: 'Drift clear of the lander.', cadet: 'Nothing to press.', engineer: 'The computer flies this part.', why: 'Orion leaves slowly so that its exhaust does not hit the lander.' },
};

export default function DockApp() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<DockEngine | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.title = 'Artemis Odyssey: docking';
    const e = new DockEngine(canvas.current!, redraw);
    setEngine(e);
    const watch = new ResizeObserver(() => e.scene.resize(canvas.current!.clientWidth, canvas.current!.clientHeight));
    watch.observe(canvas.current!);
    return () => {
      watch.disconnect();
      e.dispose();
    };
  }, []);
  return (
    <div className="af">
      <canvas ref={canvas} className="af-main" aria-label="Orion and the lander above Earth" />
      {engine?.error && <p className="af-error" role="alert">{engine.error}</p>}
      {engine?.screen === 'title' && <Title engine={engine} />}
      {engine?.screen === 'flight' && engine.mission.step !== 'done' && <Hud engine={engine} step={engine.mission.step} />}
      {engine?.screen === 'debrief' && <Debrief engine={engine} />}
      {engine?.curtain && <div className="am-curtain" role="status"><p>{engine.curtain}</p></div>}
    </div>
  );
}

function Title({ engine }: { engine: DockEngine }) {
  const { best } = engine.saved;
  return (
    <main className="af-title">
      <h1>Dock in orbit</h1>
      <p className="af-lead">Bring Orion to a Moon lander above Earth and join them, ring to ring. The last rehearsal before a landing.</p>
      <div className="af-choices">
        <button className="af-choice af-primary" disabled={!engine.ready} onClick={() => engine.start('cadet')}>
          <b>Cadet</b><span>The computer flies, you give the orders{best.cadet !== undefined && `. Best ${best.cadet}`}</span>
        </button>
        <button className="af-choice" disabled={!engine.ready} onClick={() => engine.start('engineer')}>
          <b>Engineer</b><span>You fly every metre by hand{best.engineer !== undefined && `. Best ${best.engineer}`}</span>
        </button>
      </div>
      {!engine.ready && !engine.error && <p className="af-note" role="status">Loading the spacecraft…</p>}
      <details className="af-tools"><summary>Controls</summary><DockKeys /></details>
      <p className="af-note">Based on NASA’s plan to test docking near Earth in 2027. Distances and timing are a scenario. Not a NASA product. <a href="/">All missions</a></p>
    </main>
  );
}
function DockKeys() {
  return (
    <dl className="af-keys">
      <dt><kbd>Space</kbd></dt><dd>The next order, or skip ahead</dd>
      <dt><kbd>W</kbd> <kbd>S</kbd></dt><dd>Closer, back</dd>
      <dt><kbd>A</kbd> <kbd>D</kbd></dt><dd>Left, right</dd>
      <dt><kbd>R</kbd> <kbd>F</kbd></dt><dd>Up, down</dd>
      <dt><kbd>C</kbd></dt><dd>Docking camera</dd>
      <dt><kbd>N</kbd></dt><dd>Faster time</dd>
      <dt><kbd>Shift</kbd></dt><dd>Look with the mouse without holding a button. Press again to free it</dd>
      <dt><kbd>Esc</kbd></dt><dd>Pause</dd>
    </dl>
  );
}

function Hud({ engine, step }: { engine: DockEngine; step: Exclude<DockStep, 'done'> }) {
  const m = engine.mission;
  const t = TEXT[step];
  const close = m.v[0];
  const fast = m.free && close > m.limit * 1.25 + 0.03;
  const panel = (
    <>
      <div className="af-reads">
        <Read label="Distance" value={step === 'docked' || step === 'inside' ? 'docked' : `${m.gap.toFixed(m.gap < 10 ? 2 : 1)} m`} />
        <Read label={close < -0.005 ? 'Backing away' : 'Closing'} value={`${(Math.abs(close) * 100).toFixed(0)} cm/s`} alert={fast} />
        {m.free && <Read label="Safe up to" value={`${(m.limit * 100).toFixed(0)} cm/s`} />}
        <Read label="Off centre" value={m.offset < 1 ? `${(m.offset * 100).toFixed(0)} cm` : `${m.offset.toFixed(1)} m`} alert={m.gap < 5 && m.offset > CATCH.offset} />
      </div>
      {m.free && (
        <div className="am-keys">
          <Hold engine={engine} k="KeyA">A</Hold>
          <div><Hold engine={engine} k="KeyW">W</Hold><Hold engine={engine} k="KeyS">S</Hold></div>
          <Hold engine={engine} k="KeyD">D</Hold>
          <div><Hold engine={engine} k="KeyR">R</Hold><Hold engine={engine} k="KeyF">F</Hold></div>
        </div>
      )}
      <button className="am-extra" aria-pressed={engine.scene.inside} onClick={() => engine.toggleView()}>Docking camera <kbd>C</kbd></button>
      {(m.free || step === 'leave') && <button className="am-extra" aria-pressed={m.warp > 1} onClick={() => engine.toggleSpeed()}>4× time <kbd>N</kbd></button>}
    </>
  );
  return (
    <Frame engine={engine} text={{ ...t, how: m.assist === 'cadet' ? t.cadet : t.engineer }} alert={fast ? 'Too fast for this distance. Hold S' : null}
      keys={<DockKeys />} restart={() => engine.start(m.assist)} leave={() => engine.title()} panel={panel}>
      {(m.free || step === 'latch') && <Cross m={m} />}
    </Frame>
  );
}

/** Where the port lies as seen from Orion: fly toward the dot. The line shows where Orion is drifting. */
function Cross({ m }: { m: Docking }) {
  const scale = (v: number) => Math.sign(v) * 44 * Math.min(1, Math.sqrt(Math.abs(v) / 8));
  const [x, y] = [scale(-m.p[2]), scale(m.p[1])];
  const [vx, vy] = [clamp(m.v[2] * 120, -40, 40), clamp(-m.v[1] * 120, -40, 40)];
  const good = m.offset < CATCH.offset;
  return (
    <figure className="ad-cross">
      <svg viewBox="-50 -50 100 100" role="img" aria-label={`Port is ${m.offset.toFixed(2)} metres off centre`}>
        <circle r="46" /><circle r={scale(CATCH.offset)} className="catch" /><path d="M-46 0H46M0 -46V46" />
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
  const actions = (
    <>
      <button className="af-go" onClick={() => engine.start(m.assist)}>Fly it again</button>
      <button className="af-quiet" onClick={() => engine.title()}>Title</button>
      {r.success && <a href="?mission=moon">Next: land on the Moon</a>}
    </>
  );
  return (
    <Report title={r.success ? 'Rehearsal complete' : 'Collision'} rows={r.rows} score={r.score} actions={actions}>
      {r.success ? <p>Orion and the lander joined, shared air and power, and parted again. The next step is the Moon.</p> : (
        <>
          <p>Orion hit the lander at {(m.contact!.speed * 100).toFixed(0)} cm/s. Both hulls are damaged and the crew must go home.</p>
          <p className="af-next"><b>Next time</b> Stay under the speed the panel calls safe, and start braking early.</p>
        </>
      )}
    </Report>
  );
}
