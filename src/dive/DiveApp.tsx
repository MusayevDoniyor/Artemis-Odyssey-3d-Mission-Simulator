import { LevelPicker } from '../game/level';
import { Key } from '../game/keys';
import { useEffect, useReducer, useRef, useState } from 'react';
import { MenuKeys } from '../game/SettingsWindow';
import { PhotoBar } from '../game/PhotoBar';
import '../flight/flight.css';
import '../moon/moon.css';
import '../dock/dock.css';
import { Frame, Read, Report, type StepText } from '../dock/parts';
import { GIANTS, PROBE, type Dive, type DiveLoss, type DiveStep, type GiantId } from '../sim/world/giants';
import { DiveEngine } from './engine';

const IDS = Object.keys(GIANTS) as GiantId[];
const LINES: Record<GiantId, string> = {
  jupiter: 'Eleven Earths wide, and no ground anywhere. One probe has fallen into it: Galileo’s, in 1995.',
  saturn: 'Lighter than water, with winds of 1,800 km/h. Nothing has ever measured the air below its haze.',
  uranus: 'It lies on its side and smells of rotten eggs. One spacecraft has flown past, in 1986.',
  neptune: 'The windiest planet, 30 times farther from the Sun than we are. One visit, in 1989.',
};
const TEXT: Record<Exclude<DiveStep, 'done'>, StepText> = {
  aim: {
    title: 'Set the entry angle', goal: 'Too flat and the probe skips back into space. Too steep and the load breaks it.', how: 'A flatter, D steeper. SPACE finds a safe angle.',
    why: 'The angle decides how fast the air thickens. A steep path stops the probe in seconds, with hundreds of times its weight.',
  },
  entry: { title: 'Entry', goal: 'The heat shield turns speed into light and heat.', how: '', why: 'Galileo’s shield weighed almost half the probe. Half of the shield burned away in under a minute.' },
  chute: {
    title: 'Open the parachute', goal: 'The probe is slow enough. Every second takes it deeper.', how: 'Press SPACE now.',
    why: 'Above about 1.6 times the speed of sound the cloth would tear. Too late, and the clouds are already above you.',
  },
  shield: { title: 'Drop the heat shield', goal: 'The instruments are still covered.', how: 'Press SPACE before the first clouds.', why: 'The shield pulls away by itself: it is heavy and has no parachute.' },
  sink: {
    title: 'Measure the clouds', goal: 'Three layers, each at its own pressure. The battery lasts one hour.', how: 'Keep the parachute while the button is dark. When it turns orange, press SPACE.',
    why: 'Falling slowly gives time to measure, but the battery runs out. In thick air the probe is slow enough even without a parachute.',
  },
  plunge: { title: 'Fall into the depths', goal: 'It gets hot, dark and heavy. Send data until the end.', how: 'Nothing to press.', why: 'Pressure squeezes the gas until it is hot. Galileo went silent at 22 bar and about 150 °C.' },
};
const LOSSES: Record<DiveLoss, { title: string; text: string; next: string }> = {
  skipped: { title: 'Skipped into space', text: 'The path was too flat. The probe grazed the air and flew on, still faster than the planet can hold.', next: 'Choose a steeper angle.' },
  crushedByG: { title: 'Broken by the load', text: 'The air stopped the probe harder than it was built for.', next: 'Choose a flatter angle.' },
  torn: { title: 'Parachute torn', text: 'It opened at supersonic speed.', next: 'Wait for the button.' },
  lateChute: { title: 'Too deep', text: 'The parachute stayed packed and the probe fell past the clouds with its instruments covered.', next: 'Open the parachute as soon as the button appears.' },
};

export default function DiveApp({ world }: { world: string | null }) {
  const id = IDS.find((w) => w === world) ?? 'jupiter';
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<DiveEngine | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.title = `Artemis Odyssey: ${GIANTS[id].name}`;
    const e = new DiveEngine(canvas.current!, id, redraw);
    setEngine(e);
    const watch = new ResizeObserver(() => {
      if (canvas.current) e.scene.resize(canvas.current.clientWidth, canvas.current.clientHeight);
    });
    watch.observe(canvas.current!);
    return () => {
      watch.disconnect();
      e.dispose();
    };
  }, [id]);
  const m = engine?.mission;
  return (
    <main className="af">
      <canvas role="img" ref={canvas} className="af-main" aria-label={`A probe at ${GIANTS[id].name}`} />
      {engine?.error && <p className="af-error" role="alert">{engine.error}</p>}
      {engine?.screen === 'title' && <Title engine={engine} id={id} />}
      {engine?.screen === 'flight' && m && m.step !== 'done' && (engine.scene.photo.on ? <PhotoBar photo={engine.scene.photo} /> : <Hud engine={engine} m={m} step={m.step} />)}
      {engine?.screen === 'debrief' && <Debrief engine={engine} />}
    </main>
  );
}

function Title({ engine, id }: { engine: DiveEngine; id: GiantId }) {
  return (
    <section className="af-title af-home">
      <h1>{GIANTS[id].name}</h1>
      <p className="af-lead">{LINES[id]}</p>
      <div className="af-choices">
        <button className="af-choice af-primary" disabled={!engine.ready} onClick={() => engine.start()}>
          <b>Drop a probe</b><span>Through three layers of cloud, down to {PROBE.crush} bar</span>
        </button>
        {IDS.filter((w) => w !== id).map((w) => (
          <a key={w} className="af-choice" href={`?mission=dive&world=${w}`}><b>{GIANTS[w].name}</b><span>{engine.saved.visited.includes(w) ? 'Your probe fell here' : 'Go here instead'}</span></a>
        ))}
      </div>
      <LevelPicker fact={(r) => `The probe is built for ${Math.round(GIANTS[id].maxG * r.probe)} g.`} />
      <p className="af-note">Air pressure, temperature and gravity follow NASA’s fact sheets. Cloud depths come from models. Not a NASA product. <a href="?mission=free">Other worlds</a></p>
    </section>
  );
}
function Keys() {
  return (
    <dl className="af-keys">
      <dt><kbd>Space</kbd></dt><dd>The next order, or skip ahead</dd>
      <dt><Key of="A" /> <Key of="D" /></dt><dd>Flatter, steeper</dd>
      <dt><kbd>Shift</kbd></dt><dd>Look with the mouse without holding a button. Press again to free it</dd>
      <MenuKeys />
    </dl>
  );
}

function Hud({ engine, m, step }: { engine: DiveEngine; m: Dive; step: Exclude<DiveStep, 'done'> }) {
  const { bar, t } = m.air;
  const falling = step === 'sink' || step === 'plunge';
  const panel = step === 'aim' ? (
    <>
      <div className="af-reads">
        <Read label="Entry angle" value={`${m.angle.toFixed(1)}°`} />
        <Read label="Forecast" value={m.plan.skips ? 'skips off' : `${m.plan.peak.toFixed(0)} g`} alert={!m.plan.ok} />
        <Read label="Probe is built for" value={`${m.maxG} g`} />
      </div>
      <div className="am-keys">
        <button className="af-press" aria-label="Flatter" onClick={() => engine.steer(-1)}>A</button>
        <button className="af-press" aria-label="Steeper" onClick={() => engine.steer(1)}>D</button>
      </div>
      {!m.plan.ok && <button className="am-extra" onClick={() => engine.risk()}>Drop anyway <Key of="F" /></button>}
    </>
  ) : (
    <>
      <div className="af-reads">
        <Read label="Speed" value={m.s.v > 3000 ? `${(m.s.v / 1000).toFixed(1)} km/s` : `${m.s.v.toFixed(0)} m/s`} />
        {step === 'entry' ? <Read label="Load" value={`${m.load.toFixed(0)} g`} alert={m.load > m.maxG * 0.8} /> : <Read label="Pressure" value={`${bar.toFixed(bar < 10 ? 2 : 1)} bar`} />}
        <Read label="Air" value={`${(t - 273.15).toFixed(0)} °C`} />
        {falling && <Read label="Battery" value={`${Math.ceil(m.battery / 60)} min`} alert={m.battery < 600} />}
      </div>
      {step === 'sink' && !m.cutNow && <button className="am-extra" onClick={() => engine.cut()}>Cut the parachute now <Key of="F" /></button>}
    </>
  );
  return (
    <Frame engine={engine} text={TEXT[step]} urgent={step !== 'sink' || m.cutNow} keys={<Keys />} restart={() => engine.start()} leave={() => engine.title()} panel={panel}>
      {step !== 'aim' && step !== 'entry' && <Depth m={m} bar={bar} />}
    </Frame>
  );
}

/** Where the probe is between the clouds, on a scale of pressure. */
function Depth({ m, bar }: { m: Dive; bar: number }) {
  const y = (p: number) => 10 + 250 * Math.min(1, Math.max(0, Math.log(p / 0.1) / Math.log(PROBE.crush / 0.1)));
  return (
    <figure className="ad-cross ad-depth">
      <svg viewBox="0 0 166 274" role="img" aria-label={`Pressure ${bar.toFixed(1)} bar`}>
        <path d="M14 10V260" />
        {m.planet.layers.map((l, i) => (
          <g key={l.name}>
            <path d={`M8 ${y(l.bar)}H20`} className="catch" />
            <text x="28" y={y(l.bar) + 4}>{l.name}</text>
            <text x="28" y={y(l.bar) + 17} className="dim">{l.bar} bar{m.tasted[i] === true ? ', measured' : m.tasted[i] === false ? ', missed' : ''}</text>
          </g>
        ))}
        <path d="M8 260H20" className="catch" /><text x="28" y="264">Crushed at {PROBE.crush} bar</text>
        <circle cx="14" cy={y(bar)} r="5" className="dot" />
      </svg>
    </figure>
  );
}

function Debrief({ engine }: { engine: DiveEngine }) {
  const m = engine.mission;
  const r = m.result!;
  const loss = r.loss && LOSSES[r.loss];
  const actions = (
    <>
      <button className="af-go" onClick={() => engine.start()}>Drop another probe</button>
      <button className="af-quiet" onClick={() => engine.title()}>Title</button>
      <a href="?mission=free">Other worlds</a>
    </>
  );
  return (
    <Report title={loss ? loss.title : `${m.planet.name}, measured`} on={m.rules} lost={!!loss} rows={r.rows} score={r.score} actions={actions}>
      {loss ? <><p>{loss.text}</p><p className="af-next"><b>Next time</b> {loss.next}</p></>
        : <p>The probe sent its last numbers from {m.air.bar.toFixed(1)} bar and {(m.air.t - 273.15).toFixed(0)} °C. It melts and becomes part of the planet.</p>}
    </Report>
  );
}
