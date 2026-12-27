import { counts, rules } from '../game/level';
import { codeOf } from '../game/keys';
import { startWithSpace } from '../game/start';
import { INSERTION, SLS } from '../sim/artemis2/constants';
import { DROGUE_ALTITUDE, MAIN_ALTITUDE } from '../sim/artemis2/entry';
import { ascentGuide } from '../sim/artemis2/ascent';
import { climbInput, entryInput } from '../sim/artemis2/pilot';
import { soundSynth } from '../game/audio';
import { EARTH } from '../sim/artemis2/constants';
import { planDeltaV, predict, type BurnPlan, type Prediction } from '../sim/artemis2/flight';
import { FLYBY, inCorridor, Mission, type Assist, type MissionInput, type MissionSnapshot, type Step } from '../sim/artemis2/mission';
import { OrbitMap } from './map';
import { FlightScene } from './scene';
import { loadSaved, save, type Saved } from './store';

export type Screen = 'title' | 'briefing' | 'flight' | 'debrief';
export type MainView = 'ship' | 'map';

const COUNTDOWN = 6;
/** Steps that begin a checkpoint, with the name shown to the player. */
const CHECKPOINTS: Partial<Record<Step, string>> = {
  raisePerigee: 'First orbit', tli: 'High orbit', return: 'Behind the Moon', dropModule: 'Final approach',
};

/** Owns the mission, the clock, input and both views. React only reads from it. */
export class Engine {
  mission = new Mission('cadet');
  screen: Screen = 'title';
  view: MainView = 'ship';
  paused = false;
  ready = false;
  error: string | null = null;
  countdown: number | null = null;
  planned: { plan: BurnPlan; prediction: Prediction } | null = null;
  saved: Saved = loadSaved();
  /** Width covered by the planner, so the map can centre in what is left. */
  covered = 0;
  readonly scene: FlightScene;
  readonly map: OrbitMap;
  private keys = new Set<string>();
  private held: Partial<Record<'left' | 'right' | 'up' | 'down' | 'fire', boolean>> = {};
  /** Set after a cutoff or separation, so a key still held does not fire the engine. A new press clears it. */
  private fireLock = false;
  /** A cadet presses once and the engine burns until the plan is done. */
  private latched = false;
  private raf = 0;
  private last = 0;
  private uiAge = 0;
  private lastStep: Step | null = null;
  private checkpoint: { label: string; state: MissionSnapshot } | null = null;
  private restartAt: { label: string; state: MissionSnapshot } | null = null;
  private lastLog = 0;
  /** Real seconds since the last mission message. */
  logAge = 0;
  /** Shown at closest approach: explains why Artemis II flies past the Moon. */
  moonCard = false;
  /** Seconds of outside view left before the debrief opens. */
  private aftermath: number | null = null;
  private soundAge = 0;
  private hum = -1;

  constructor(gl: HTMLCanvasElement, map: HTMLCanvasElement, private notify: () => void) {
    this.scene = new FlightScene(gl);
    this.map = new OrbitMap(map);
    this.scene.onGraphicsLost = () => {
      this.paused = true;
      this.error = 'The graphics card ran out of memory. Close other tabs and reload; your last checkpoint is saved.';
      this.notify();
    };
    this.scene.load().then(
      () => { this.ready = true; this.notify(); },
      () => { this.error = 'The 3D models could not be loaded. Check your connection and reload the page.'; this.notify(); }
    );
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    soundSynth.hush();
    this.scene.dispose();
  }

  /** The guidance computer flies the climb. Any steering key takes over. */
  autopilot = true;
  private waited = 0;

  // ------------------------------------------------------------ flow

  brief(assist: Assist) {
    soundSynth.init();
    this.begin(new Mission(assist, rules()));
    this.checkpoint = this.restartAt = null;
    this.screen = 'briefing';
    this.notify();
  }
  fly() {
    this.screen = 'flight';
    this.notify();
  }
  resume(from: { label: string; state: MissionSnapshot }) {
    soundSynth.init();
    this.begin(Mission.restore(from.state, rules()));
    this.checkpoint = this.restartAt = from;
    this.screen = 'flight';
    this.notify();
  }
  get retry() {
    return this.restartAt;
  }
  title() {
    this.begin(new Mission('cadet'));
    this.screen = 'title';
    this.notify();
  }
  private begin(m: Mission) {
    this.autopilot = m.assist === 'cadet';
    this.waited = 0;
    this.scene.mouse.release();
    this.mission = m;
    this.planned = null;
    this.countdown = null;
    this.paused = false;
    this.lastStep = null;
    this.lastLog = m.log.length;
    this.view = 'ship';
    this.fireLock = true;
    this.aftermath = null;
    this.moonCard = false;
    this.map.reset();
    this.hum = -1;
    soundSynth.hush();
  }

  /** Jumps to the next event. The map shows the whole path on the way. */
  jump() {
    const m = this.mission;
    if (m.warpTarget !== null || m.burning) return;
    m.warpToNext();
    if (m.warpTarget !== null && !(m.timeToIgnition === null && m.step === 'entry')) this.view = 'map';
    this.notify();
  }
  closeMoonCard() {
    this.moonCard = false;
    this.notify();
  }

  /** The one thing a cadet should do next in orbit. SPACE and the orange button both run it. */
  nextMove(): { label: string; run: () => void } | null {
    const m = this.mission;
    if (m.phase !== 'orbit' || m.burning || m.warpTarget !== null || this.moonCard) return null;
    const next = m.nextEvent();
    const jump = next && { label: next.label === 'ignition' ? 'Go to ignition' : next.label === 'entry' ? 'Fly home' : `Fly to ${next.label}`, run: () => this.jump() };
    if (m.plan) return planDeltaV(m.plan) > 0 ? jump : null;
    if (m.assist !== 'cadet') return m.step === 'dropStage' || m.canDropModule ? { label: 'Separate', run: () => this.separate() } : jump;
    if (m.stormActive && m.storm!.shelterStarted === null) return { label: 'Build the shelter', run: () => m.takeShelter() };
    if (m.step === 'dropStage' || m.canDropModule) return { label: 'Separate', run: () => this.separate() };
    if (m.stormActive || !m.moduleAttached || onCourse(m, m.prediction)) return jump;
    return { label: 'Get the burn plan', run: () => { if (!this.houston()) this.draft(); } };
  }
  private separate() {
    if (!this.mission.action()) return;
    soundSynth.playStageSep();
    this.fireLock = true;
    this.notify();
  }

  /** Speeds up the wait for the next order of the climb or the way down. Null when an order is due. */
  pace(): { label: string; run: () => void } | null {
    const m = this.mission;
    let top = 0;
    if (m.phase === 'ascent') {
      const waiting = m.assist === 'cadet' || this.autopilot ? ascentGuide(m.ascent).cue === 'none' : m.ascent.srbAttached ? m.ascent.t < SLS.srbBurn - 5 : m.ascent.apogee < 180_000 || m.ascent.perigee < -800_000;
      // Time runs normally for the last seconds before the cutoff.
      if (waiting && !m.ascent.srbAttached && m.ascent.apogee > INSERTION.apogee * 0.15) return { label: 'Cut off at 2,200 km', run: () => {} };
      if (waiting) top = this.autopilot ? 8 : 4;
    } else if (m.entry) {
      const { drogue, mains, altitude } = m.entry;
      if (mains || altitude > (drogue ? MAIN_ALTITUDE : DROGUE_ALTITUDE) * (m.assist === 'cadet' ? 1 : 1.5)) top = 12;
    }
    return top ? { label: m.warp < top ? 'Skip ahead' : 'Normal speed', run: () => m.setWarp(m.warp < top ? top : 1) } : null;
  }
  /** The SPACE key: launch, separate, cut off, open parachutes. */
  primary() {
    const m = this.mission;
    if (this.screen !== 'flight' || this.paused || !this.ready) return;
    if (m.phase === 'pad') {
      this.countdown = this.countdown === null ? COUNTDOWN : Math.min(this.countdown, 1);
      return;
    }
    if (this.moonCard) return this.closeMoonCard();
    const move = this.nextMove() ?? this.pace();
    if (move) {
      // The same key fires the engine, so it must be pressed again for that.
      this.fireLock = true;
      move.run();
      return this.notify();
    }
    if (m.phase === 'orbit') {
      if (m.assist === 'cadet' && m.plan) this.latched = true;
      return;
    }
    if (!m.plan) this.separate();
  }

  setPlan(plan: BurnPlan | null) {
    const had = !!this.mission.plan;
    this.mission.setPlan(plan);
    const now = this.mission.plan;
    this.planned = now && this.mission.flight ? { plan: now, prediction: predict(this.mission.flight, now) } : null;
    if (!had && now) this.view = 'map';
    this.notify();
  }
  draft() {
    this.setPlan(this.mission.draftPlan());
  }
  /** Returns false when Mission Control finds no solution. */
  houston(): boolean {
    const plan = this.mission.askHouston();
    if (plan) this.setPlan(plan);
    return !!plan;
  }
  toggleView() {
    if (this.mission.phase !== 'orbit') return;
    this.view = this.view === 'ship' ? 'map' : 'ship';
    this.scene.mouse.release();
    this.notify();
  }
  toggleHold() {
    const m = this.mission;
    if (m.phase === 'orbit' && (m.holdAttitude || m.assist === 'cadet' || m.pointingError < 5)) m.holdAttitude = !m.holdAttitude;
    this.notify();
  }
  togglePause() {
    if (this.screen !== 'flight') return;
    this.paused = !this.paused;
    if (this.paused) this.scene.mouse.release();
    this.keys.clear();
    this.hum = -1;
    soundSynth.hush();
    this.notify();
  }
  get warps(): number[] {
    const p = this.mission.phase;
    return p === 'ascent' ? [1, 2, 4] : p === 'entry' ? [1, 2, 4, 12] : [1, 10, 100, 1000];
  }
  shiftWarp(by: 1 | -1) {
    const list = this.warps;
    const i = list.findIndex((w) => w >= this.mission.warp);
    this.mission.setWarp(list[Math.min(list.length - 1, Math.max(0, (i < 0 ? list.length - 1 : i) + by))]);
    this.notify();
  }
  hold(control: 'left' | 'right' | 'up' | 'down' | 'fire', on: boolean) {
    this.held[control] = on;
    if (control === 'fire') this.fireLock = false;
  }

  // ------------------------------------------------------------ input

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement) return;
    if (this.screen === 'title') return startWithSpace(e);
    if (this.screen !== 'flight') return;
    const k = codeOf(e);
    const flightKey = ['Space', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k);
    if (flightKey) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(k);
    if (this.paused && k !== 'Escape' && k !== 'KeyP') return;
    if (k === 'Space' && this.aftermath !== null) this.aftermath = 0;
    else if (k === 'Space') {
      this.fireLock = false;
      this.primary();
    }
    else if (k === 'KeyM') this.toggleView();
    else if (k === 'KeyG') this.toggleAutopilot();
    else if (k === 'ShiftLeft' || k === 'ShiftRight') { if (this.view === 'ship') this.scene.mouse.toggle(); }
    else if (k === 'KeyN') this.moonCard ? this.closeMoonCard() : this.jump();
    else if (k === 'KeyE') this.mission.takeShelter();
    else if (k === 'KeyT') this.toggleHold();
    else if (k === 'Comma') this.shiftWarp(-1);
    else if (k === 'Period') this.shiftWarp(1);
    else if (k === 'Escape' || k === 'KeyP' || k === 'KeyO') this.togglePause();
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(codeOf(e));
    if (e.code === 'Space') {
      this.fireLock = false;
      // A focused button would otherwise be clicked by the same key that flies the ship.
      if (this.screen === 'flight' && !this.paused) e.preventDefault();
    }
  };
  private onBlur = () => {
    this.keys.clear();
    this.held = {};
  };
  /** Hands the climb to the guidance computer, or takes it back. */
  toggleAutopilot() {
    if (!['pad', 'ascent', 'entry'].includes(this.mission.phase)) return;
    this.autopilot = !this.autopilot;
    this.notify();
  }
  /** The computer steers; the player still gives the orders. An order that waits too long is given by the computer. */
  private climb(dt: number): MissionInput {
    const m = this.mission;
    // Apogee grows by tens of kilometres a second at the end, so time slows down for the cutoff.
    if (!m.ascent.srbAttached && m.ascent.apogee > 1_000_000 && m.warp > 1) m.setWarp(1);
    this.waited = ascentGuide(m.ascent).cue === 'none' ? 0 : this.waited + dt;
    if (this.waited > 4) {
      this.waited = 0;
      this.separate();
    }
    return climbInput(m);
  }
  /** The way down with the computer: it rolls the capsule and opens a parachute the player forgets. */
  private descend(dt: number): MissionInput {
    const m = this.mission;
    const e = m.entry!;
    this.waited = e.mains || e.altitude > (e.drogue ? MAIN_ALTITUDE : DROGUE_ALTITUDE) ? 0 : this.waited + dt;
    if (this.waited > 4) {
      this.waited = 0;
      this.separate();
    }
    return entryInput(m);
  }
  private input(dt: number): MissionInput {
    const on = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const h = (k: 'left' | 'right' | 'up' | 'down') => (this.held[k] ? 1 : 0);
    const m = this.mission;
    if (!m.plan || m.phase !== 'orbit') this.latched = false;
    const fire = this.latched || this.keys.has('Space') || !!this.held.fire;
    if (m.assist === 'cadet' && m.burning && m.remainingDeltaV <= 0) {
      this.fireLock = true;
      this.latched = false;
    }
    const right = Math.max(on('KeyD', 'ArrowRight'), h('right')) - Math.max(on('KeyA', 'ArrowLeft'), h('left'));
    if (this.autopilot && m.phase === 'ascent') {
      if (!right && !on('KeyW', 'KeyS', 'ArrowUp', 'ArrowDown') && !h('up') && !h('down')) return this.climb(dt);
      this.autopilot = false;
    }
    if (this.autopilot && m.entry) {
      if (!right) return this.descend(dt);
      this.autopilot = false;
    }
    // The map looks down from the north and the camera usually from the south, so D must follow the view in use.
    const mirrored = m.phase === 'orbit' && this.view === 'ship' && this.scene.side > 0;
    return {
      turn: mirrored ? -right : right,
      throttle: Math.max(on('KeyW', 'ArrowUp'), h('up')) - Math.max(on('KeyS', 'ArrowDown'), h('down')),
      burn: fire && !this.fireLock,
    };
  }

  // ------------------------------------------------------------ frame

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    const m = this.mission;
    if (this.screen === 'flight' && !this.paused && this.ready) {
      if (this.countdown !== null) this.runCountdown(dt);
      const wasBurning = m.burning;
      const wasJumping = m.warpTarget !== null;
      const wasPast = !!m.flyby;
      const wasFalling = !!m.entry;
      const above = m.entry?.altitude ?? 0;
      if (!this.moonCard) m.advance(dt, this.input(dt));
      if (wasJumping && m.warpTarget === null && !m.plan) this.view = 'ship';
      if (m.entry && !m.entry.mains && m.warp > 2) {
        // Time slows down well before a parachute is due, and again when it is.
        const due = m.entry.drogue ? MAIN_ALTITUDE : DROGUE_ALTITUDE;
        if ([due * 1.6, due].some((h) => above >= h && m.entry!.altitude < h)) m.setWarp(2);
      }
      if (!wasFalling && m.entry) this.autopilot = m.assist === 'cadet';
      if (!wasPast && m.flyby && m.phase === 'orbit') {
        this.moonCard = true;
        this.view = 'ship';
        m.warpTarget = null;
        m.setWarp(1);
      }
      if (m.burning !== wasBurning) {
        if (m.burning) this.view = 'ship';
        this.planned = m.plan && m.flight ? { plan: m.plan, prediction: predict(m.flight, m.plan) } : null;
      } else if (this.planned && !m.plan) this.planned = null;
      this.logAge += dt;
      this.trackStep();
      this.sound(dt);
      if (this.aftermath !== null) {
        this.aftermath -= dt;
        if (this.aftermath <= 0) {
          this.screen = 'debrief';
          this.scene.mouse.release();
          this.notify();
        }
      }
    }
    const { phase } = m;
    if (this.screen === 'title') soundSynth.playMusic('menu');
    else if (phase !== 'done') soundSynth.playMusic(phase === 'orbit' ? 'space' : phase === 'entry' ? 'descent' : 'launch');
    const lit = this.countdown === null ? 0 : Math.min(1, Math.max(0, (4 - this.countdown) / 1.5));
    this.scene.offset = this.screen === 'title' ? 0.2 : 0;
    this.scene.lift = this.screen === 'flight' && (m.phase === 'pad' || m.phase === 'ascent') ? 0.05 : 0;
    this.scene.update(m, this.paused ? 0 : dt, lit);
    if (m.flight) {
      const full = this.screen === 'debrief' || this.view === 'map';
      this.map.draw(m, this.planned, dt, full && this.screen === 'flight' && window.innerWidth > 1180 ? 340 : 0, full ? this.covered : 0);
    }
    this.uiAge += dt;
    if (this.uiAge > 0.05) {
      this.uiAge = 0;
      if (this.screen === 'flight') this.notify();
    }
  };

  private runCountdown(dt: number) {
    const before = this.countdown!;
    const after = before - dt;
    if (Math.ceil(after) !== Math.ceil(before)) soundSynth.playCountdownBeep(after <= 0);
    if (before > 4 && after <= 4) soundSynth.playIgnitionRoar();
    this.countdown = after;
    if (after <= 0) {
      this.countdown = null;
      this.mission.launch();
    }
  }

  private trackStep() {
    const m = this.mission;
    if (m.phase === 'done') {
      if (this.aftermath === null) this.finish();
      return;
    }
    const step = m.step;
    if (step !== this.lastStep) {
      const name = CHECKPOINTS[step];
      if (name && this.lastStep !== null && this.checkpoint?.label !== name) {
        this.checkpoint = this.restartAt = { label: name, state: m.snapshot() };
        this.saved = { ...this.saved, checkpoint: this.checkpoint };
        save(this.saved);
      }
      if (this.lastStep !== null) soundSynth.playClick();
      this.lastStep = step;
    }
    if (m.log.length !== this.lastLog) {
      if (m.log[m.log.length - 1].tone === 'bad') soundSynth.playCautionAlarm();
      this.lastLog = m.log.length;
      this.logAge = 0;
    }
  }

  private finish() {
    const r = this.mission.result!;
    const assist = this.mission.assist;
    soundSynth.hush();
    if (r.success) {
      soundSynth.playSuccess();
      this.saved = { best: counts(this.mission.rules) ? { ...this.saved.best, [assist]: Math.max(this.saved.best[assist] ?? 0, r.score) } : this.saved.best, checkpoint: null };
      save(this.saved);
    } else soundSynth.playCrash();
    this.view = 'ship';
    this.aftermath = r.success ? 2.5 : 3.4;
    this.notify();
  }

  /** Engine hum outside the launch. Web Audio queues every change, so only real changes are sent. */
  private setHum(level: number) {
    if (Math.abs(level - this.hum) < 0.02 && (level > 0) === (this.hum > 0)) return;
    this.hum = level;
    soundSynth.stopLaunch();
    soundSynth.resetAtmosphere();
    soundSynth.setThrustVolume(level);
  }

  private sound(dt: number) {
    this.soundAge += dt;
    if (this.soundAge < 0.1) return;
    this.soundAge = 0;
    const m = this.mission;
    if (m.phase === 'ascent') {
      this.hum = -1;
      const a = m.ascent;
      soundSynth.updateLaunchAcoustics({
        throttle: a.throttle, altitudeKm: (a.r - EARTH.radius) / 1000, dynamicPressureKpa: a.q / 1000, machNumber: a.mach,
        srbSeparated: !a.srbAttached, coreSeparated: false, isCockpit: false, cameraDistanceM: 150, radialVelocityMs: 0,
      });
    } else if (m.phase === 'orbit') {
      this.setHum(m.burning ? 0.3 : 0);
    } else if (m.phase === 'entry' && m.entry) {
      this.setHum(m.entry.drogue > 0 ? 0.08 : Math.min(0.8, m.entry.g / 7));
    }
  }
}

/** True when the path already meets the current step's goal, so waiting is the right move. */
export function onCourse(m: Mission, p: Prediction | null): boolean {
  if (!p || !m.flight) return false;
  if (m.step === 'raisePerigee') return p.perigee > 150_000;
  if (m.step === 'raiseApogee') return p.perigee > 150_000 && Math.abs(p.apogee - 70_000_000) < 8_000_000;
  if (m.step === 'dropStage' || m.step === 'dropModule' || (m.stormActive && !m.storm?.shelterStarted)) return false;
  if (m.step === 'entry') return true;
  if (m.flyby) return !!p.home && inCorridor(p.home.perigee);
  return !!p.moon && p.end !== 'moonImpact' && p.moon.altitude > FLYBY.low && p.moon.altitude < FLYBY.high;
}
