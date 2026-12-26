import { limits } from '../game/level';
import { hint, Key, KeyName } from '../game/keys';
import { PhotoButton } from '../game/PhotoBar';
import { MenuKeys, MissionsLink, SettingsButton, SoundButton } from '../game/SettingsWindow';
import { useState, type ReactNode } from 'react';
import { clamp, DEG } from '../sim/artemis2/constants';
import { LANDER, RETURN_PROP } from '../sim/lunar/lander';
import { MoonMission } from '../sim/lunar/mission';
import { FLAT } from '../sim/world/descent';
import { RELICS } from '../sim/world/relics';
import { HOT, layerAt } from '../sim/world/drill';
import type { Expedition } from '../sim/world/expedition';
import { CLOSE, type Surface } from '../sim/world/surface';
import { Dash, Signal } from './Dash';
import { ALERTS, EX_STEPS, FLYING, REMOTE, ROAMING, STEPS, TASKS, type Text } from './content';
import type { Mission, MoonEngine, Pad } from './engine';

const num = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const dist = (m: number) => (m < 10_000 ? `${num(m)} m` : `${num(m / 1000, m < 100_000 ? 1 : 0)} km`);

/** Title, goal, keys and reason for what the player does now. */
function brief(m: Mission): { title: string; goal: string; how: string; why: string } {
  const cadet = m.step === 'approach' ? m.pilot === 'auto' : m.assist === 'cadet';
  const from = (t: Text) => ({ title: t.title, goal: (!cadet && t.engineerGoal) || t.goal, how: limits(cadet ? t.cadet : t.engineer, m.rules), why: t.why });
  if (m.step === 'done') return { title: '', goal: '', how: '', why: '' };
  if (m.step !== 'surface') {
    if (m instanceof MoonMission) return from(STEPS[m.step as keyof typeof STEPS]);
    const x = m as Expedition;
    if (x.cruise !== null) return from(FLYING);
    const text = from(EX_STEPS[x.kind][x.step as keyof (typeof EX_STEPS)['mars']]);
    return x.step === 'aboard' && x.site.world === 'venus' ? { ...text, how: '{E} sends out the robot, SPACE takes off, {L} leaves.' } : text;
  }
  const s = m.surface!;
  if (s.race && !s.race.done) {
    return {
      title: 'Race', goal: 'Drive between the flags, one gate after another.', how: '{W} drives, {R} gives full power, {S} brakes. Brake early.',
      why: `Your weight presses the wheels to the ground. Here it is ${num((s.place.g / 9.80665) * 100)}% of what it is on Earth, so turning and braking take that much longer.`,
    };
  }
  const goal = s.goal;
  if (!goal) {
    const text = from(!s.manned || s.remote ? REMOTE : ROAMING);
    return s.relic && !s.relic.done ? { ...text, goal: `${RELICS[s.relic.id].craft}, an Apollo lander, stands here. Follow the mark. Three finds lie around too: more bars on the scanner mean closer.` } : text;
  }
  const task = TASKS[goal.id];
  const { kind } = s.intent;
  const drive = s.riding ? `{W} forward, {S} brakes and reverses, {A} and {D} steer.${s.spec.crewed ? ' {R} is full power.' : ''}` : '{W}, {A}, {S} and {D} walk, {J} jumps. Drag the mouse to look.';
  let how = drive;
  if (s.drill) how = cadet ? 'The drill stops by itself to cool down.' : `Hold SPACE to cut, let go to cool. Stay below ${HOT} °C or the ice is lost.`;
  else if (kind === 'right') how = 'The rover lies on its side. Press SPACE to set it upright.';
  else if (kind === 'act' || kind === 'ride' || kind === 'leave') how = 'You are there. Press SPACE.';
  else if (cadet) how = kind === 'aim' ? 'Press SPACE and you turn there by yourself.' : `Press SPACE and you go there by yourself. Or: ${drive}`;
  return { title: task.title, goal: task.goal, how, why: task.why };
}

export function Hud({ engine }: { engine: MoonEngine }) {
  const m = engine.mission!;
  const [help, setHelp] = useState(false);
  if (m.step === 'done') return null;
  const text = brief(m);
  const last = m.log[m.log.length - 1];
  const next = engine.next();
  const danger = warning(m);
  const s = m.step === 'surface' ? m.surface : null;
  const drilling = s?.drill && !s.drill.auto;
  return (
    <>
      <section className="af-step" aria-live="polite">
        <Route m={m} place={engine.place} />
        <h2>{text.title}</h2>
        <p>{text.goal}</p>
        <p className="af-how">{hint(text.how)}</p>
        <button className="af-link" aria-expanded={help} onClick={() => setHelp(!help)}>{help ? 'Hide the physics' : 'Why?'}</button>
        {help && <p className="af-why">{text.why}</p>}
      </section>
      <section className="af-time am-sys">
        {m.warp > 1 && <span className="af-rate">{m.warp}× time</span>}
        <SoundButton />
        <button onClick={() => engine.togglePause()}>Pause <kbd>P</kbd></button>
      </section>
      {danger ? <p className="af-log bad" role="alert">{hint(danger)}</p>
        : last && engine.logAge < 6 && <p className={`af-log ${last.tone}`} role="status">{hint(last.text)}</p>}

      {s && !s.busy && <GoalMark engine={engine} s={s} />}
      {s?.drill && <DrillView s={s} />}

      <div className="am-deck">
      {s?.riding && !s.busy && <Dash engine={engine} s={s} />}
      <section className={`af-panel af-bottom am-bottom ${s?.riding && !s.busy ? 'am-riding' : ''}`}>
        <Reads m={m} />
        {m.step === 'approach' && <Keys engine={engine} rise={m.pilot === 'hand' || (!(m instanceof MoonMission) && m.cruise !== null)} />}
        {s && !s.busy && <Keys engine={engine} />}
        {s?.riding && s.spec.crewed && !s.busy && <Hold engine={engine} k="KeyR" className="am-extra am-touch">Full power <Key of="R" /></Hold>}
        <Views engine={engine} />
        {engine.extras().map((o) => (
          <button key={o.key} className="am-extra" aria-pressed={o.ready || undefined} onClick={() => { o.run(); }}>{o.label} <Key of={o.key} /></button>
        ))}
        {drilling ? <Hold engine={engine} k="Space" className="af-action ready">{next!.label} <kbd>Space</kbd></Hold> : next && (
          <button className={`af-action ${next.ready ? 'ready' : ''}`} disabled={next.wait} onClick={() => engine.run()}>
            {next.label} {next.key && <Key of={next.key} />}
          </button>
        )}
      </section>
      </div>

      {s?.alert && <Storm engine={engine} s={s} />}
      {engine.paused && (
        <div className="af-pause" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          <MoonKeys />
          <button className="af-go" autoFocus onClick={() => engine.togglePause()}>Resume</button>
          {engine.retry && <button className="af-quiet" onClick={() => engine.resume(engine.retry!)}>Retry from {engine.retry.label.toLowerCase()}</button>}
          {engine.mode !== 'free' && <button className="af-quiet" onClick={() => engine.start(m.assist)}>Start over</button>}
          <PhotoButton photo={engine.scene.photo} />
          <SettingsButton />
          <button className="af-quiet" onClick={() => engine.title()}>{engine.mode === 'free' ? 'Choose another world' : 'Leave to title'}</button>
          <MissionsLink />
        </div>
      )}
    </>
  );
}

function Storm({ engine, s }: { engine: MoonEngine; s: Surface }) {
  const a = ALERTS[s.alert!];
  return (
    <div className="am-storm" role="alertdialog" aria-label={a.title}>
      <h2>{a.title}</h2>
      <p>{a.text}</p>
      {a.choices.map((c, i) => <button key={c} onClick={() => engine.decide(i)}><Key of={`${i + 1}`} /> {c}</button>)}
    </div>
  );
}

function DrillView({ s }: { s: Surface }) {
  const d = s.drill!;
  const heat = clamp((d.temp - d.cold) / ((HOT - d.cold) * 1.25), 0, 1);
  let from = 0;
  return (
    <div className="am-drill" role="group" aria-label="Drill">
      <div className="am-hole">
        {s.layers.map((l) => {
          const h = l.to - from;
          from = l.to;
          return <span key={l.name} style={{ flexGrow: h, background: l.color }}>{l.name}</span>;
        })}
        <i style={{ height: `${(d.depth / d.target) * 100}%` }} className={d.running ? 'on' : ''} />
      </div>
      <dl>
        <dt>Depth</dt><dd>{num(d.depth, d.target < 10 ? 1 : 0)} of {d.target} cm</dd>
        <dt>Layer</dt><dd>{layerAt(s.layers, d.depth).name}</dd>
        <dt>Bit</dt><dd className={d.temp > HOT ? 'hot' : ''}>{num(d.temp)} °C</dd>
      </dl>
      <div className="am-heat"><i style={{ width: `${heat * 100}%` }} className={d.temp > HOT ? 'hot' : ''} /><u style={{ left: '80%' }} /></div>
    </div>
  );
}

function Views({ engine }: { engine: MoonEngine }) {
  if (!engine.seat) return null;
  const { first, mouse } = engine.scene;
  const m = engine.mission!;
  const walks = m.step === 'surface' && !m.surface!.riding ? m.surface : null;
  return (
    <div className="am-views" role="group" aria-label="View">
      <button aria-pressed={first} onClick={() => engine.toggleFirst()}><Key of="V" /> First person</button>
      <button aria-pressed={mouse.locked} onClick={() => engine.toggleMouse()}><kbd>Shift</kbd> Mouse look</button>
      {walks && <button aria-pressed={walks.helmet} onClick={() => engine.lights()}><Key of="F" /> Helmet lamp</button>}
    </div>
  );
}

export function MoonKeys() {
  return (
    <dl className="af-keys">
      <dt><kbd>Space</kbd></dt><dd>Do the next thing</dd>
      <dt><Key of="W" /> <Key of="A" /> <Key of="S" /> <Key of="D" /></dt><dd>Move the landing ring or the craft, walk, drive</dd>
      <dt><Key of="R" /> <Key of="F" /></dt><dd>Landing by hand: slower, faster descent. Free flight: up, down</dd>
      <dt><Key of="E" /></dt><dd>Get on or off the rover</dd>
      <dt><Key of="N" /></dt><dd>Faster time while driving</dd>
      <dt><Key of="R" /> <Key of="T" /></dt><dd>On the crew rover: full power, race</dd>
      <dt><Key of="F" /> <Key of="C" /></dt><dd>On the ground: lights, height of the rover</dd>
      <dt><Key of="1" /> to <Key of="4" /></dt><dd>Drive, crab, spin, crawl or walk</dd>
      <dt><Key of="Q" /></dt><dd>Free flight: drive the walking robot</dd>
      <dt><Key of="J" /></dt><dd>Jump</dd>
      <dt><Key of="G" /></dt><dd>Landing: the computer or you</dd>
      <dt><Key of="V" /></dt><dd>See through the eyes of the crew, or from behind</dd>
      <dt><kbd>Shift</kbd></dt><dd>Look with the mouse without holding a button. Press again to free it</dd>
      <dt>Mouse</dt><dd>Hold a button and drag to look around, wheel to zoom</dd>
      <MenuKeys />
    </dl>
  );
}

type Leg = [string, string[]];
const ROUTES: Record<'moon' | 'mars' | 'free', Leg[]> = {
  moon: [['Orion', ['undock', 'transfer']], ['Descent', ['ignition', 'braking', 'approach']], ['Moonwalk', ['surface']], ['Return', ['liftoff', 'ascent', 'docking']]],
  mars: [['Arrival', ['orbit']], ['Heat', ['entry']], ['Parachute', ['chute']], ['Rockets', ['braking', 'approach']], ['Jezero', ['surface']]],
  free: [['Orbit', ['orbit']], ['Descent', ['braking', 'approach']], ['Ground', ['surface', 'aboard']]],
};
function Route({ m, place }: { m: Mission; place: string }) {
  const route = ROUTES[m instanceof MoonMission ? 'moon' : m.kind];
  const at = route.findIndex(([, steps]) => steps.includes(m.step));
  return (
    <>
      {!(m instanceof MoonMission) && m.kind === 'free' && <p className="am-place">{m.body.world.name}, {place}</p>}
      <ol className="af-route">
        {route.map(([name], i) => <li key={name} className={i < at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}>{name}</li>)}
      </ol>
    </>
  );
}

/** The one thing about to end the landing, if any. */
function warning(m: Mission): string | null {
  const s = m.step === 'surface' ? m.surface : null;
  if (s?.riding) {
    const r = s.rover;
    if (r.slip > 0.5) return r.mode === 'step' ? 'The wheels are slipping. Turn across the slope' : 'The wheels are slipping. Press {4}';
    if (r.scrapes) return r.stance === 'high' ? 'The belly rubs on the ground. Go around' : 'The belly rubs on the ground. Press {C} to stand higher';
    if (r.lean > 0.75 && !r.tipped) return 'About to tip over. Steer less';
  }
  if (s && !s.busy && !s.lit && (!s.riding || s.spec.lamps) && (s.place.ground.light?.(...s.here) ?? 1) < 0.08) return 'It is dark. Press {F} for light';
  if (!(m instanceof MoonMission) && m.step === 'chute' && m.assist !== 'cadet' && m.clearance < 1_900) return 'Too low. Light the rockets now';
  if (m.step !== 'approach' || (!(m instanceof MoonMission) && m.cruise !== null)) return null;
  const c = m.craft;
  if (m.hoverTime < (m instanceof MoonMission ? 0 : 12)) return m instanceof MoonMission ? 'You are burning the fuel for the trip home. Land now' : 'Almost out of fuel. Land now';
  if (!(m instanceof MoonMission) && m.ring && m.crowded(...m.ring)) return `${RELICS[m.relic!.id].craft} is too close. ${m.pilot === 'auto' ? 'Press SPACE' : 'Fly further away'}`;
  if (m.pilot === 'auto') return m.clearance < 60 && m.slopeAt(...m.target) > m.rules.touchdown.slope ? 'The ring is on a slope. Press SPACE' : null;
  if (m.clearance < 40 && -c.v[1] > 4) return 'Too fast. Hold {R}';
  if (m.clearance < 15 && Math.hypot(c.v[0], c.v[2]) > m.rules.touchdown.horizontal) return 'Drifting. Let go of the keys';
  return null;
}

function Read({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return <div className={`af-read ${alert ? 'alert' : ''}`}><span>{label}</span><b>{value}</b></div>;
}

function Reads({ m }: { m: Mission }) {
  const c = m.craft;
  const s = m.surface;
  if (m.step === 'surface' && s) {
    if (s.riding && !s.race && !s.goals.length) return null;
    return (
      <div className="af-reads">
        {!s.riding && <Read label="Walked" value={`${num(s.walker.walked)} m`} />}
        {s.race && !s.race.done ? <><Read label="Gate" value={`${s.race.next + 1} of ${s.race.gates.length}`} /><Read label="Time" value={`${num(s.race.time, 1)} s`} /></>
          : s.goals.length > 0 ? <Read label="Tasks done" value={`${s.goals.filter((g) => g.done).length} of ${s.goals.length}`} />
          : <Read label="Your weight" value={`${num((m.body.g / 9.80665) * 100)}% of home`} />}
        {!s.riding && s.nearest && <Signal d={s.nearest.d} left={s.finds.filter((f) => !f.done).length} />}
      </div>
    );
  }
  if (m instanceof MoonMission && (m.step === 'undock' || m.step === 'transfer' || m.step === 'docking')) {
    return <div className="af-reads"><Read label="Distance to Orion" value={m.gap > 0 ? `${num(m.gap, 1)} m` : 'docked'} /><Read label="Propellant" value={`${num(c.prop / 1000, 1)} t`} /></div>;
  }
  if (m.step === 'approach') {
    const drift = Math.hypot(c.v[0], c.v[2]);
    const cruise = m instanceof MoonMission ? null : m.cruise;
    const [x, z] = m.ring!;
    const slope = m.slopeAt(x, z);
    const spare = clamp(m instanceof MoonMission ? (c.prop - RETURN_PROP) / (LANDER.prop * 0.065) : m.hoverTime / 60, 0, 1);
    return (
      <div className="af-reads">
        <Read label="Height" value={`${num(Math.max(0, m.clearance), m.clearance < 20 ? 1 : 0)} m`} />
        <Read label={c.v[1] > 0.05 ? 'Rising' : 'Descending'} value={`${num(Math.abs(c.v[1]), 1)} m/s`} alert={cruise === null && m.clearance < 40 && -c.v[1] > m.rules.touchdown.vertical} />
        <Read label="Sideways" value={`${num(drift, 1)} m/s`} alert={cruise === null && m.clearance < 25 && drift > m.rules.touchdown.horizontal} />
        <Read label="Slope in ring" value={`${num(slope, 1)}°`} alert={slope >= FLAT} />
        {Number.isFinite(m.hoverTime) && (
          <div className={`af-read am-fuel ${m.hoverTime < (m instanceof MoonMission ? 45 : 20) ? 'alert' : ''}`}>
            <span>Fuel to spare</span>
            <b>{num(Math.max(0, m.hoverTime))} s</b>
            <div className="af-meter"><i style={{ width: `${spare * 100}%` }} /></div>
          </div>
        )}
      </div>
    );
  }
  if (!(m instanceof MoonMission)) {
    const inAir = m.step === 'entry' || m.step === 'chute';
    if (m.step === 'orbit' || m.step === 'aboard') {
      return (
        <div className="af-reads">
          <Read label="Gravity" value={`${num(m.body.g / 9.80665, 2)} of Earth’s`} />
          <Read label="Ground level" value={`${num(m.site.elevation)} m`} />
        </div>
      );
    }
    return (
      <div className="af-reads">
        <Read label="Height" value={dist(Math.max(0, m.clearance))} />
        <Read label="Speed" value={`${num(m.speed)} m/s`} />
        {inAir && <Read label="Mach" value={num(m.mach, 1)} alert={m.step === 'entry' && m.mach < m.rules.mach} />}
        {inAir && <Read label="Peak braking" value={`${num(m.maxG, 1)} g`} />}
        {m.step === 'braking' && <Read label="To the site" value={dist(Math.max(0, m.range))} />}
      </div>
    );
  }
  return (
    <div className="af-reads">
      <Read label="Altitude" value={dist(Math.max(0, m.clearance))} />
      <Read label="Speed" value={`${num(m.speed)} m/s`} />
      {m.step === 'ignition' && <Read label={m.toIgnition > 0 ? 'Fire in' : 'Fire now'} value={`${num(Math.max(0, m.toIgnition), 0)} s`} alert={m.toIgnition < 6} />}
      {(m.step === 'ignition' || m.step === 'braking') && <Read label="To the site" value={dist(Math.max(0, m.range))} />}
      <Read label="Propellant" value={`${num(c.prop / 1000, 1)} t`} />
    </div>
  );
}

function Hold({ engine, k, className = 'af-press', children }: { engine: MoonEngine; k: Pad; className?: string; children: ReactNode }) {
  const off = () => engine.hold(k, false);
  return (
    <button
      className={className}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); engine.walking = false; engine.hold(k, true); }}
      onPointerUp={off} onPointerCancel={off} onLostPointerCapture={off}
    >{children}</button>
  );
}
function Keys({ engine, rise = false }: { engine: MoonEngine; rise?: boolean }) {
  return (
    <div className="am-keys">
      <Hold engine={engine} k="KeyA"><KeyName of="A" /></Hold>
      <div><Hold engine={engine} k="KeyW"><KeyName of="W" /></Hold><Hold engine={engine} k="KeyS"><KeyName of="S" /></Hold></div>
      <Hold engine={engine} k="KeyD"><KeyName of="D" /></Hold>
      {rise && <div><Hold engine={engine} k="KeyR"><KeyName of="R" /></Hold><Hold engine={engine} k="KeyF"><KeyName of="F" /></Hold></div>}
    </div>
  );
}

/** Marks the current goal in the view, or points to the side it lies on. */
function GoalMark({ engine, s }: { engine: MoonEngine; s: Surface }) {
  const to = s.intent;
  const { earth, ground } = s.place;
  const g = s.goal;
  const [x, z] = s.here;
  let target = { x: to.x, z: to.z, label: g ? TASKS[g.id].name : '', lift: 1.4 };
  const gate = s.race && !s.race.done ? s.race.gates[s.race.next] : null;
  if (gate) target = { x: gate[0], z: gate[1], label: `Gate ${s.race!.next + 1}`, lift: 3.4 };
  else if (to.kind === 'ride' || (to.kind === 'walk' && to.x === s.rover.x && to.z === s.rover.z)) target = { ...target, label: 'Rover', lift: 2 };
  else if (g?.id === 'board') target.lift = 6;
  else if (!g && s.nearest && s.nearest.d < CLOSE) target = { ...s.nearest.find, label: 'Find', lift: 1.8 };
  else if (!g && s.relic && !s.relic.done) target = { ...s.relic, label: RELICS[s.relic.id].craft, lift: 5 };
  else if (!g) {
    // Free flight: the way back to the ship.
    const [lx, lz] = s.landed;
    if (s.distance(lx, lz) < 30) return null;
    target = { x: lx, z: lz, label: 'Ship', lift: 12 };
  }
  const sky = !gate && to.kind === 'aim' && earth;
  const at = sky
    ? engine.scene.project(x + Math.cos(earth.azimuth * DEG) * 1e4, ground.height(x, z) + 1.7 + Math.tan(earth.elevation * DEG) * 1e4, z + Math.sin(earth.azimuth * DEG) * 1e4)
    : engine.scene.project(target.x, ground.height(target.x, target.z) + target.lift, target.z);
  const { innerWidth: W, innerHeight: H } = window;
  const seen = at.front && at.x > 60 && at.x < W - 60;
  const bearing = (sky ? earth.azimuth * DEG : Math.atan2(target.z - z, target.x - x)) - engine.scene.facing(s);
  const right = Math.sin(bearing) > 0;
  const label = sky ? 'Earth' : `${target.label} ${num(s.distance(target.x, target.z))} m`;
  return seen
    ? <span className="am-goal" style={{ left: at.x, top: clamp(at.y, 150, H - 190) }}>{label}</span>
    : <span className={`am-goal am-side ${right ? 'right' : 'left'}`}>{right ? `${label} →` : `← ${label}`}</span>;
}
