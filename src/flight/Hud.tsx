import { limits } from '../game/level';
import { codeOf, hint, Key, KeyName } from '../game/keys';
import { PhotoButton } from '../game/PhotoBar';
import { MissionsLink, SettingsButton, SoundButton } from '../game/SettingsWindow';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ascentGuide } from '../sim/artemis2/ascent';
import { clamp, DEG, EARTH, SLS } from '../sim/artemis2/constants';
import { DROGUE_ALTITUDE, MAIN_ALTITUDE, RECOVERY_RANGE } from '../sim/artemis2/entry';
import { altitude, burnDuration, moonRange, planDeltaV, type Prediction } from '../sim/artemis2/flight';
import { elements } from '../sim/artemis2/gravity';
import { CORRIDOR, DOSE_LIMIT, FLYBY, STORM, type Mission } from '../sim/artemis2/mission';
import type { Step } from '../sim/artemis2/mission';
import { STEP_ORDER, STEPS } from './content';
import { Controls } from './Controls';
import { onCourse, type Engine } from './engine';
import { km } from './map';

const num = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pad2 = (v: number) => String(Math.floor(v)).padStart(2, '0');
function clock(s: number): string {
  const t = Math.max(0, s);
  const d = Math.floor(t / 86_400);
  return `${d > 0 ? `${d}d ` : ''}${pad2((t % 86_400) / 3600)}:${pad2((t % 3600) / 60)}:${pad2(t % 60)}`;
}
const distance = (m: number) => (!Number.isFinite(m) ? 'escape' : m < 10_000 ? `${num(m)} m` : m < 100_000 ? `${num(m / 1000, 1)} km` : km(m));

export function Hud({ engine }: { engine: Engine }) {
  const m = engine.mission;
  const [help, setHelp] = useState(false);
  const step = m.step;
  const danger = warning(m);
  const text = STEPS[step];
  const cadet = m.assist === 'cadet';
  const last = m.log[m.log.length - 1];
  const fresh = last && engine.logAge < 6;
  return (
    <>
      <section className="af-step" aria-live="polite">
        <Route step={step} />
        <h2>{text.title}</h2>
        <p>{limits(text.goal, m.rules)}</p>
        {cadet && <p className="af-how">{hint(text.how)}</p>}
        <button className="af-link" aria-expanded={help} onClick={() => setHelp(!help)}>{help ? 'Hide the physics' : 'Why?'}</button>
        {help && <p className="af-why">{text.why}</p>}
      </section>

      <TimeBar engine={engine} />
      {danger && <p className="af-log bad" role="alert">{hint(danger)}</p>}
      {fresh && !danger && <p className={`af-log ${last.tone}`} role="status">{hint(last.text)}</p>}

      {(m.phase === 'pad' || m.phase === 'ascent') && <AscentPanel engine={engine} />}
      {m.phase === 'orbit' && <OrbitPanel engine={engine} />}
      {m.phase === 'entry' && <EntryPanel engine={engine} />}

      {engine.moonCard && !engine.paused && m.flyby && (
        <section className="af-moon" role="dialog" aria-label="Behind the Moon">
          <h2>You are behind the Moon</h2>
          <p>
            {km(m.flyby.altitude)} above the surface, {km(altitude(m.flight!))} from Earth. This is the turning point of Artemis II.
            The crew flies past and does not land: Orion has no legs, and too little fuel to land and take off again. The Moon landing mission on the title page uses a separate lander.
          </p>
          <p>The Moon’s gravity has already bent your path toward home.</p>
          <button className="af-go" autoFocus onClick={() => engine.closeMoonCard()}>Head home <kbd>Space</kbd></button>
        </section>
      )}

      {engine.paused && (
        <div className="af-pause" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          <Controls />
          <button className="af-go" autoFocus onClick={() => engine.togglePause()}>Resume</button>
          <button className="af-quiet" onClick={() => { engine.brief(m.assist); engine.fly(); }}>Restart from the pad</button>
          <PhotoButton photo={engine.scene.photo} />
          <SettingsButton />
          <button className="af-quiet" onClick={() => engine.title()}>Leave to title</button>
          <MissionsLink />
        </div>
      )}
    </>
  );
}

const ROUTE: Array<[string, Step]> = [['Launch', 'liftoff'], ['Earth orbit', 'raisePerigee'], ['Moon', 'tli'], ['Home', 'return']];

/** Where this step sits in the whole journey. */
function Route({ step }: { step: Step }) {
  const at = STEP_ORDER.indexOf(step);
  const leg = ROUTE.filter(([, first]) => at >= STEP_ORDER.indexOf(first)).length - 1;
  return (
    <ol className="af-route">
      {ROUTE.map(([name], i) => (
        <li key={name} className={i < leg ? 'done' : ''} aria-current={i === leg ? 'step' : undefined}>{name}</li>
      ))}
    </ol>
  );
}

/** The one thing about to end the flight, if any. */
function warning(m: Mission): string | null {
  const a = m.ascent;
  if (m.phase === 'ascent') {
    if (a.qAlpha > a.loadLimit * 0.55) return a.alpha > 0 ? 'Too much side load. Tilt back with {A}' : 'Too much side load. Tilt over with {D}';
    if (a.g > SLS.maxG * 0.9) return 'Too much g. Hold {S} to throttle back';
  }
  if (m.phase === 'entry' && m.entry) {
    const e = m.entry;
    if (e.g > m.rules.entryG * 0.8) return 'Load near the limit. Lift up with {A}';
    if (!Number.isFinite(e.predictedRange) && e.drogue === 0) return 'Skipping out. Lift down with {D}';
    if (e.altitude < 4500 && e.drogue === 0) return 'Open the parachutes now';
  }
  return null;
}

function TimeBar({ engine }: { engine: Engine }) {
  const m = engine.mission;
  const rate = m.burning ? m.burnRate : m.warp;
  return (
    <section className="af-time" aria-label="Mission time">
      <output className="af-clock">{engine.countdown !== null ? `T−${Math.ceil(engine.countdown)}` : clock(m.time)}</output>
      {m.phase !== 'pad' && (
        <div className="af-warps">
          {m.burning || m.warpTarget !== null ? (
            <span className="af-rate">{num(Math.round(rate))}× time</span>
          ) : (
            engine.warps.map((w) => (
              <button key={w} aria-pressed={m.warp === w} onClick={() => m.setWarp(w)}>{w}×</button>
            ))
          )}
        </div>
      )}
      <div className="af-sys">
        <SoundButton />
        <button onClick={() => engine.togglePause()}>Pause <kbd>P</kbd></button>
      </div>
    </section>
  );
}

function Readout({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className={`af-read ${alert ? 'alert' : ''}`}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

/** A bar with a limit mark. */
function Bar({ label, value, limit, max, text }: { label: string; value: number; limit: number; max: number; text: string }) {
  const hot = value > limit * 0.8;
  return (
    <div className={`af-bar ${hot ? 'alert' : ''}`}>
      <span>{label}</span>
      <div><i style={{ width: `${clamp(value / max, 0, 1) * 100}%` }} /><u style={{ left: `${(limit / max) * 100}%` }} /></div>
      <b>{text}</b>
    </div>
  );
}

/** Direction dial: 0° points up, angles grow clockwise. Needle, optional guidance mark, optional flight-path ring. */
function Dial({ from, to, needle, target, path, marks, value, label }: {
  from: number; to: number; needle: number; target?: number; path?: number; marks: Array<[number, string]>; value: string; label: string;
}) {
  const half = to > 130;
  const [cx, cy, r] = half ? [52, 74, 62] : [44, 128, 112];
  const at = (v: number, d: number): [number, number] => {
    const a = (clamp(v, from, to) - 90) * DEG;
    return [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
  };
  const seg = (v: number, r0: number, r1: number) => {
    const [x1, y1] = at(v, r0);
    const [x2, y2] = at(v, r1);
    return { x1, y1, x2, y2 };
  };
  const [ax, ay] = at(from, r);
  const [bx, by] = at(to, r);
  return (
    <figure className="af-dial">
      <svg viewBox="0 -8 190 184" role="img" aria-label={`${label} ${value}`}>
        <path d={`M${ax} ${ay} A${r} ${r} 0 0 1 ${bx} ${by}`} />
        {marks.map(([v, name]) => {
          const [x, y] = at(v, r + 8);
          return (
            <g key={v}>
              <line {...seg(v, r - 9, r)} />
              <text x={x} y={y + 4} textAnchor={v === 0 || v === 180 ? 'middle' : 'start'}>{name}</text>
            </g>
          );
        })}
        {path !== undefined && <circle cx={at(path, r)[0]} cy={at(path, r)[1]} r="5" className="path" />}
        {target !== undefined && <circle cx={at(target, r)[0]} cy={at(target, r)[1]} r="8" className="target" />}
        <line {...seg(needle, 0, r + 2)} className="needle" />
      </svg>
      <figcaption><b>{value}</b> {label}</figcaption>
    </figure>
  );
}

/** A control that works by holding. `cue` lights it up when a cadet should be pressing it. */
function Press({ engine, control, cue = false, children }: { engine: Engine; control: 'left' | 'right' | 'up' | 'down'; cue?: boolean; children: ReactNode }) {
  const off = () => engine.hold(control, false);
  return (
    <button
      className={`af-press ${cue ? 'cue' : ''}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); engine.hold(control, true); }}
      onPointerUp={off} onPointerCancel={off} onLostPointerCapture={off}
    >{children}</button>
  );
}

function Action({ engine, label, ready }: { engine: Engine; label: string; ready: boolean }) {
  return (
    <button className={`af-action ${ready ? 'ready' : ''}`} onClick={() => engine.primary()}>{label} <kbd>Space</kbd></button>
  );
}

function AscentPanel({ engine }: { engine: Engine }) {
  const m = engine.mission;
  const a = m.ascent;
  const cadet = m.assist === 'cadet';
  const g = ascentGuide(a);
  const alt = a.r - EARTH.radius;
  const vAir = a.vt - EARTH.spinAtPad * (a.r / EARTH.radius);
  const moving = Math.hypot(a.vr, vAir) > 40;
  const cue = cadet || engine.autopilot ? g.cue : 'none';
  const flying = cadet && m.phase === 'ascent' && !engine.autopilot;
  const label = m.phase === 'pad' ? 'Launch' : engine.pace()?.label ?? (cue !== 'none' || !cadet ? (a.srbAttached ? 'Separate' : 'Cut off') : a.srbAttached ? 'Separate at 2:06' : 'Cut off at 2,200 km');
  return (
    <>
    <section className="af-panel af-corner left">
      <div className="af-reads">
        <Readout label="Altitude" value={distance(alt)} />
        {a.srbAttached ? <Readout label="Air speed" value={`${num(Math.hypot(a.vr, vAir))} m/s`} />
          : <Readout label="Orbital speed" value={`${num(Math.hypot(a.vr, a.vt))} m/s`} />}
        <Readout label="Apogee" value={a.apogee > 1000 ? km(a.apogee) : '0 km'} alert={!a.srbAttached && a.apogee > 1_700_000} />
      </div>
      <div className="af-bars">
        <Bar label="Air load" value={a.qAlpha} limit={a.loadLimit} max={a.loadLimit * 1.2} text={`${num((a.qAlpha / a.loadLimit) * 100)}%`} />
        <Bar label="G-load" value={a.g} limit={SLS.maxG} max={6} text={`${num(a.g, 1)} g`} />
        <Bar label="Throttle" value={a.throttle} limit={9} max={1} text={`${num(a.throttle * 109)}%`} />
        <Bar label="Core fuel" value={a.coreProp / SLS.coreProp} limit={9} max={1} text={`${num((a.coreProp / SLS.coreProp) * 100)}%`} />
        <div className="af-throttle"><Press engine={engine} control="down" cue={flying && a.throttle - g.throttle > 0.03}><KeyName of="S" /> less</Press><Press engine={engine} control="up" cue={flying && g.throttle - a.throttle > 0.03}><KeyName of="W" /> more</Press></div>
      </div>
    </section>
    <section className="af-panel af-corner right">
      <div className="af-steer">
        <Press engine={engine} control="left" cue={flying && a.pitch - g.pitch > 1.5}><KeyName of="A" /></Press>
        <Dial
          from={-15} to={115} needle={a.pitch} target={cadet && m.phase === 'ascent' ? g.pitch : undefined}
          path={moving ? Math.atan2(vAir, a.vr) / DEG : undefined} marks={[[0, '0'], [30, '30'], [60, '60'], [90, '90']]} value={`${num(a.pitch)}°`} label="tilt"
        />
        <Press engine={engine} control="right" cue={flying && g.pitch - a.pitch > 1.5}><KeyName of="D" /></Press>
      </div>
      <button className="af-quiet af-auto" aria-pressed={engine.autopilot} onClick={() => engine.toggleAutopilot()}><Key of="G" /> {engine.autopilot ? 'Autopilot is flying' : 'Autopilot off'}</button>
      <Action engine={engine} label={engine.countdown !== null ? 'Skip the count' : label} ready={m.phase === 'pad' || cue !== 'none'} />
    </section>
    </>
  );
}

const STEPS_DV = [100, 10, 1, 0.1, 0.01];

/** Repeats while held, so big changes do not need many clicks. */
function Nudge({ children, onNudge, label }: { children: ReactNode; onNudge: () => void; label: string }) {
  const timer = useRef(0);
  const act = useRef(onNudge);
  act.current = onNudge;
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const run = (wait: number) => {
    act.current();
    timer.current = window.setTimeout(() => run(70), wait);
  };
  return (
    <button
      aria-label={label}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); run(380); }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onKeyDown={(e) => { if (e.key === 'Enter') act.current(); }}
    >{children}</button>
  );
}

/** Runs these while their key is down; the ones in `held` repeat, slowly at first. */
function useKeys(jobs: Record<string, (() => void) | undefined>, held: string[]) {
  const now = useRef(jobs);
  now.current = jobs;
  useEffect(() => {
    let timer = 0;
    let key = '';
    const stop = () => { window.clearTimeout(timer); key = ''; };
    const down = (e: KeyboardEvent) => {
      const code = codeOf(e);
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement || !now.current[code]) return;
      stop();
      const run = (wait: number) => {
        now.current[code]?.();
        if (held.includes(code)) timer = window.setTimeout(() => run(70), wait);
      };
      key = code;
      run(380);
    };
    const up = (e: KeyboardEvent) => { if (codeOf(e) === key) stop(); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', stop);
    };
  }, []);
}

function Verdict({ label, value, good, note }: { label: string; value: string; good: boolean | null; note?: string }) {
  return (
    <div className={`af-verdict ${good === null ? '' : good ? 'good' : 'bad'}`}>
      <span>{label}</span>
      <b>{value}</b>
      {note && <i>{note}</i>}
    </div>
  );
}

function Outcome({ m, p }: { m: Mission; p: Prediction }) {
  const step = m.step;
  if (m.flight!.icpsAttached) {
    return (
      <>
        <Verdict label="Perigee" value={km(p.perigee)} good={p.perigee > 150_000} note="above 150 km" />
        <Verdict label="Apogee" value={Number.isFinite(p.apogee) ? km(p.apogee) : 'escape'} good={step === 'raiseApogee' ? Math.abs(p.apogee - 70_000_000) < 8_000_000 : null} note={step === 'raiseApogee' ? 'near 70,000 km' : undefined} />
      </>
    );
  }
  const moon = p.moon;
  const hit = p.end === 'moonImpact';
  const passOk = !!moon && !hit && moon.altitude > FLYBY.low && moon.altitude < FLYBY.high;
  const home = p.home?.perigee;
  const homeOk = home !== undefined && home > CORRIDOR.low && home < CORRIDOR.high;
  return (
    <>
      {!m.flyby && <Verdict label="Moon pass" value={hit ? 'impact' : moon ? km(moon.altitude) : 'no pass'} good={passOk} note="100 to 15,000 km" />}
      {(m.flyby || m.assist === 'engineer') && (
        <Verdict
          label="Return perigee" value={home === undefined ? (p.end === 'escape' ? 'leaves Earth' : 'none yet') : km(home)}
          good={m.flyby ? homeOk : home !== undefined ? homeOk || null : passOk ? null : false}
          note={!m.flyby && passOk && !homeOk ? 'trim it after the flyby' : home === undefined || homeOk ? '42 to 64 km' : home < CORRIDOR.low ? 'too steep, aim 42 to 64 km' : 'too shallow, aim 42 to 64 km'}
        />
      )}
    </>
  );
}

/** Cadets get a ready plan; changing it by hand is there for the curious. */
function Tools({ folded, children }: { folded: boolean; children: ReactNode }) {
  return folded ? <details className="af-tools"><summary>Change the burn yourself</summary>{children}</details> : children;
}

function OrbitPanel({ engine }: { engine: Engine }) {
  const m = engine.mission;
  const f = m.flight!;
  const [size, setSize] = useState(10);
  const [axis, setAxis] = useState<'prograde' | 'radial'>('prograde');
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const step = m.step;
  useEffect(() => {
    engine.covered = panel.current?.offsetWidth ?? 0;
    return () => { engine.covered = 0; };
  }, [engine]);
  useEffect(() => {
    setFailed(false);
    const fine = step === 'return' || step === 'outbound' || step === 'flyby';
    setSize(step === 'raiseApogee' ? 100 : fine ? 1 : 10);
    setAxis(step === 'return' ? 'radial' : 'prograde');
  }, [step]);

  const plan = m.plan;
  const el = elements(f.x, f.y, f.vx, f.vy);
  const near = moonRange(f, f.t) < 66_000_000;
  const tig = m.timeToIgnition;
  const shown = engine.planned?.prediction ?? m.prediction;
  const burnable = step !== 'dropStage' && step !== 'dropModule' && step !== 'storm' && m.moduleAttached;
  const change = (part: Partial<{ t: number; prograde: number; radial: number }>) => plan && engine.setPlan({ ...plan, ...part });
  const nudge = (sign: 1 | -1) => plan && change({ [axis]: Math.round((plan[axis] + sign * size) * 100) / 100 });
  const locked = m.burning || m.delivered > 0;
  const editable = burnable && !m.burning;
  const cadet = m.assist === 'cadet';
  const askHouston = () => setFailed(!engine.houston());
  const sooner = () => plan && change({ t: Math.max(f.t + 60, plan.t - 60) });
  const later = () => plan && change({ t: plan.t + 60 });
  const byHand = editable && !cadet && !engine.paused;
  const tuning = byHand && plan && !locked;
  useKeys({
    ...(byHand && { KeyG: () => (plan ? engine.setPlan(null) : engine.draft()), KeyE: askHouston }),
    ...(tuning && {
      KeyW: () => nudge(1), KeyS: () => nudge(-1), KeyR: later, KeyF: sooner,
      KeyV: () => setAxis(axis === 'prograde' ? 'radial' : 'prograde'), KeyC: () => setSize(STEPS_DV[(STEPS_DV.indexOf(size) + 1) % STEPS_DV.length]),
    }),
  }, ['KeyW', 'KeyS', 'KeyR', 'KeyF']);
  const move = engine.nextMove();
  const next = m.nextEvent();
  const calm = !plan && onCourse(m, m.prediction);
  const moment = m.assist === 'cadet' && tig !== null && tig < 1 && !m.burning;
  return (
    <>
      <section className="af-panel af-side" ref={panel}>
        {m.stormActive && <StormPanel engine={engine} />}
        {shown && step !== 'dropModule' && (
          <div className="af-verdicts">
            <h3>{plan ? 'After this burn' : 'Current path'}</h3>
            <Outcome m={m} p={shown} />
          </div>
        )}
        {burnable && !plan && !cadet && (
          <div className="af-row">
            <button className={calm ? 'af-quiet' : 'af-go'} onClick={() => engine.draft()}>Plan a burn <Key of="G" /></button>
          </div>
        )}
        {editable && !cadet && (
          <div className="af-row">
            <button className="af-quiet" onClick={askHouston}>Ask Houston <Key of="E" /> <small>−2 points</small></button>
            {plan && <button className="af-quiet" onClick={() => engine.setPlan(null)}>Discard <Key of="G" /></button>}
          </div>
        )}
        {failed && <p className="af-note" role="status">Houston has no solution from here. Try another burn point.</p>}
        {plan && !locked && (
          <Tools folded={cadet}>
          <div className="af-planner">
            <div className="af-tabs" role="group" aria-label="Burn direction">
              <button aria-pressed={axis === 'prograde'} onClick={() => setAxis('prograde')}>Forward<b>{num(plan.prograde, 2)}</b></button>
              <button aria-pressed={axis === 'radial'} onClick={() => setAxis('radial')}>Outward<b>{num(plan.radial, 2)}</b></button>
            </div>
            <div className="af-nudge">
              <Nudge label={`Subtract ${size} m/s`} onNudge={() => nudge(-1)}>−</Nudge>
              <output>{num(plan[axis], 2)}<small> m/s</small></output>
              <Nudge label={`Add ${size} m/s`} onNudge={() => nudge(1)}>+</Nudge>
            </div>
            <div className="af-sizes" role="group" aria-label="Step size">
              {STEPS_DV.map((s) => <button key={s} aria-pressed={size === s} onClick={() => setSize(s)}>{s}</button>)}
            </div>
            <div className="af-when">
              <span>Burn in</span><b>{clock(plan.t - f.t)}</b>
              <Nudge label="One minute earlier" onNudge={sooner}>−1m</Nudge>
              <Nudge label="One minute later" onNudge={later}>+1m</Nudge>
              <Nudge label="One hour later" onNudge={() => change({ t: plan.t + 3600 })}>+1h</Nudge>
            </div>
            {!cadet && <p className="af-note">{hint('{W} {S} change it, {V} direction, {C} step, {R} {F} time')}</p>}
            {next && !cadet && planDeltaV(plan) > 0 && (
              <button className={onCourse(m, engine.planned?.prediction ?? null) ? 'af-go' : 'af-quiet'} disabled={m.warpTarget !== null} onClick={() => engine.jump()}>
                {m.warpTarget !== null ? 'On the way' : 'Go to ignition'} <Key of="N" />
              </button>
            )}
            <p className="af-note">{num(burnDuration(f, planDeltaV(plan)))} s burn. {num(m.deltaVLeft)} m/s in the tanks.</p>
          </div>
          </Tools>
        )}
      </section>

      <section className="af-panel af-bottom af-orbit">
        <div className="af-reads">
          <Readout label="Altitude" value={distance(altitude(f))} />
          <Readout label="Speed" value={`${num(Math.hypot(f.vx, f.vy) / 1000, 3)} km/s`} />
          {near || el.apogee > 250_000_000 ? <Readout label="To the Moon" value={km(moonRange(f, f.t))} />
            : <Readout label={f.x * f.vx + f.y * f.vy > 0 ? 'Apogee' : 'Perigee'} value={distance(f.x * f.vx + f.y * f.vy > 0 ? el.apogee : el.perigee)} />}
          {plan ? <Readout label="Off target" value={`${num(m.pointingError, 1)}°`} alert={m.pointingError > 5} /> : <Readout label="Fuel left" value={`${num(m.deltaVLeft)} m/s`} />}
        </div>
        {m.warpTarget !== null ? (
          <p className="af-travel" role={plan ? 'status' : undefined}>{plan ? 'Flying to the burn point' : `Flying on. ${clock(m.warpTarget - f.t)} to go`}</p>
        ) : move ? (
          <button className="af-action ready" onClick={() => { move.run(); }}>{move.label} <kbd>Space</kbd></button>
        ) : plan && planDeltaV(plan) > 0 ? (
          <div className="af-burn">
            <div className="af-togo">
              <span>{m.burning ? 'To go' : tig !== null && tig > 0 ? 'Ignition in' : 'Fire now'}</span>
              <b>{m.burning ? `${num(m.remainingDeltaV, m.remainingDeltaV < 20 ? 2 : 0)} m/s` : clock(Math.max(0, tig ?? 0))}</b>
            </div>
            <div className="af-meter"><i style={{ width: `${clamp(m.delivered / planDeltaV(plan), 0, 1) * 100}%` }} /></div>
            <div className="af-row">
              {m.assist === 'engineer' && (
                <>
                  <Press engine={engine} control="left"><KeyName of="A" /></Press>
                  <Press engine={engine} control="right"><KeyName of="D" /></Press>
                </>
              )}
              {!cadet && <button className="af-quiet" aria-pressed={m.holdAttitude} disabled={!m.holdAttitude && m.assist === 'engineer' && m.pointingError > 5} onClick={() => engine.toggleHold()}>
                Hold attitude <Key of="T" />
              </button>}
              <button
                className={`af-action ${moment || m.burning ? 'ready' : ''}`}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); if (cadet) engine.primary(); else engine.hold('fire', true); }}
                onPointerUp={() => engine.hold('fire', false)} onLostPointerCapture={() => engine.hold('fire', false)}
              >{cadet ? (m.burning ? 'Burning' : 'Fire the engine') : 'Hold to fire'} <kbd>Space</kbd></button>
            </div>
          </div>
        ) : (
          <>
            {!cadet && (step === 'dropStage' || m.canDropModule) && <Action engine={engine} label="Separate" ready />}
            {!cadet && calm && next && (
              <button className="af-action ready" onClick={() => engine.jump()}>Jump to {next.label} <Key of="N" /></button>
            )}
          </>
        )}
      </section>
      <Labels engine={engine} />
    </>
  );
}

function StormPanel({ engine }: { engine: Engine }) {
  const m = engine.mission;
  const s = m.storm!;
  const wait = s.start - m.time;
  const setup = s.shelterStarted === null ? null : s.shelterStarted + STORM.shelterSetup - m.time;
  return (
    <div className="af-storm">
      <h3>{wait > 0 ? `Protons arrive in ${clock(wait)}` : `Storm ends in ${clock(s.start + STORM.duration - m.time)}`}</h3>
      <Bar label="Crew dose" value={m.dose} limit={DOSE_LIMIT} max={DOSE_LIMIT * 1.4} text={`${num(m.dose)} mSv`} />
      {setup === null ? m.assist === 'engineer' && (
        <button className="af-go" onClick={() => m.takeShelter()}>Build the shelter <Key of="E" /></button>
      ) : (
        <p className="af-note">{setup > 0 ? `Shelter ready in ${clock(setup)}` : 'Crew inside. Engines are locked until the storm ends.'}</p>
      )}
    </div>
  );
}

function Labels({ engine }: { engine: Engine }) {
  if (engine.view !== 'ship') return null;
  return (
    <>
      {(['moon', 'earth'] as const).map((k) => {
        const l = engine.scene.labels[k];
        return l.visible && <span key={k} className="af-label" style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%` }}>{k === 'moon' ? 'Moon' : 'Earth'}</span>;
      })}
    </>
  );
}

function EntryPanel({ engine }: { engine: Engine }) {
  const m = engine.mission;
  const e = m.entry!;
  const cadet = m.assist === 'cadet';
  const miss = (e.predictedRange - RECOVERY_RANGE) / 1000;
  const spot = Number.isFinite(miss) ? clamp(0.5 + Math.sign(miss) * Math.pow(Math.min(1, Math.abs(miss) / 3000), 0.5) * 0.5, 0, 1) : 1;
  const cue = (e.drogue === 0 && e.altitude < DROGUE_ALTITUDE) || (e.drogue > 0 && e.mains === 0 && e.altitude < MAIN_ALTITUDE);
  // Cadet mark: roll that would steer the landing point toward the ship.
  const steering = cadet && !engine.autopilot && e.altitude > 15_000 && e.g > 0.05;
  const want = clamp(e.bank + clamp(miss / 8, -50, 50), 0, 180);
  return (
    <>
    <section className="af-panel af-corner left">
      <div className="af-reads">
        <Readout label="Altitude" value={distance(e.altitude)} />
        <Readout label="Speed" value={`${num(e.speed)} m/s`} />
        <Readout label="Heat" value={`${num(e.heat / 1e6, 2)} MW/m²`} />
      </div>
      <div className="af-bars">
        <Bar label="G-load" value={e.g} limit={m.rules.entryG} max={m.rules.entryG * 1.2} text={`${num(e.g, 1)} g`} />
        <div className="af-land">
          <span>Landing point</span>
          <div><u /><i style={{ left: `${spot * 100}%` }} /></div>
          <b>{!Number.isFinite(miss) ? 'skipping out' : Math.abs(miss) < 15 ? 'at the ship' : `${num(Math.abs(miss))} km ${miss < 0 ? 'short' : 'long'}`}</b>
        </div>
      </div>
    </section>
    <section className="af-panel af-corner right">
      {e.drogue === 0 && (
        <div className="af-steer">
          <Press engine={engine} control="left" cue={steering && e.bank - want > 4}><KeyName of="A" /></Press>
          <Dial from={0} to={180} needle={e.bank} target={steering ? want : undefined} marks={[[0, 'lift up'], [90, '90'], [180, 'lift down']]} value={`${num(e.bank)}°`} label="roll" />
          <Press engine={engine} control="right" cue={steering && want - e.bank > 4}><KeyName of="D" /></Press>
        </div>
      )}
      {e.drogue === 0 && <button className="af-quiet af-auto" aria-pressed={engine.autopilot} onClick={() => engine.toggleAutopilot()}><Key of="G" /> {engine.autopilot ? 'Autopilot is flying' : 'Autopilot off'}</button>}
      <Action engine={engine} label={engine.pace()?.label ?? (e.drogue === 0 ? 'Drogues' : 'Mains')} ready={cadet && cue} />
    </section>
    </>
  );
}
