import { counts, rules } from '../game/level';
import { codeOf } from '../game/keys';
import { startWithSpace } from '../game/start';
import { soundSynth, type MusicTrackId } from '../game/audio';
import { MoonMission, type Assist, type MoonInput, type Site } from '../sim/lunar/mission';
import type { MoonSnapshot } from '../sim/lunar/mission';
import { Expedition, type ExSite, type ExSnapshot } from '../sim/world/expedition';
import { RELICS, type RelicId } from '../sim/world/relics';
import { MODES } from '../sim/world/rover';
import { FLAT } from '../sim/world/descent';
import { wrap, type Race, type Surface } from '../sim/world/surface';
import { WORLDS } from '../sim/world/worlds';
import { ALERTS, TASKS } from './content';
import { MoonScene } from './scene';
import { buildSite, loadSite, type LandingSite, type SiteOrder } from './site';
import { loadSaved, save, type Checkpoint, type Mode, type Saved } from './store';

export type Screen = 'title' | 'flight' | 'debrief';
export type Pad = 'KeyW' | 'KeyA' | 'KeyS' | 'KeyD' | 'KeyR' | 'KeyF' | 'Space';
export type Mission = MoonMission | Expedition;
export interface Order {
  label: string;
  /** Lights the button. */
  ready: boolean;
  key: string;
  run: () => void;
  wait?: boolean;
}

const CHECKPOINTS: Record<Mode, Record<string, string>> = {
  moon: { ignition: 'Low orbit', approach: 'Above Mons Mouton', surface: 'On the Moon', liftoff: 'Ready to leave' },
  mars: { approach: 'Above Jezero', surface: 'On Mars' },
  free: {},
};
const SITES = { moon: '/assets/moon/mouton.json', mars: '/assets/mars/jezero.json' };
const MUSIC: Partial<Record<Mission['step'], MusicTrackId>> = { surface: 'surface', aboard: 'surface', braking: 'descent', entry: 'descent', chute: 'descent', approach: 'descent' };
const MOVES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const DRILL_WARP = 8;
const TRAVEL_WARP = 4;
const FLIGHT_KEYS = new Set(['Space', 'KeyT', 'KeyR', 'KeyF', 'KeyJ', 'KeyV', 'KeyG', 'KeyC', 'KeyQ', 'ShiftLeft', 'ShiftRight', ...MOVES]);
const FAST = 3;
/** Time runs normally for the last metres of a landing. */
const SLOW_BELOW = 30;

/** Owns a mission on the ground of some world, the clock and input. React only reads from it. */
export class MoonEngine {
  mission: Mission | null = null;
  screen: Screen = 'title';
  paused = false;
  error: string | null = null;
  saved: Saved;
  /** Text shown over black while hours pass or ground is being built. */
  curtain: string | null = null;
  /** Cadet: the astronaut or the rover goes toward the goal without a key held. */
  walking = false;
  logAge = 0;
  retry: Checkpoint | null = null;
  /** Free flight: name of the place below. */
  place = '';
  readonly scene: MoonScene;
  private relic: RelicId | undefined;
  private land: LandingSite | null = null;
  private models = false;
  private keys = new Set<string>();
  private raf = 0;
  private last = 0;
  private uiAge = 0;
  private hidden = 0;
  private shock = 0;
  private lapped: Race | null = null;
  private gate = 0;
  private lastStep: string | null = null;
  private lastDone = 0;
  private lastLog = 0;
  private aftermath: number | null = null;
  private hum = -1;
  /** What the wheels and the drill were last told: speed, or -1 while digging. */
  private work = 0;
  private stride = 0;
  private gone = false;

  constructor(canvas: HTMLCanvasElement, readonly mode: Mode, private notify: () => void) {
    this.saved = loadSaved(mode);
    this.scene = new MoonScene(canvas);
    this.scene.onGraphicsLost = () => {
      this.paused = true;
      this.error = 'The graphics card ran out of memory. Close other tabs and reload; your last checkpoint is saved.';
      this.notify();
    };
    this.scene.onLook = (dx, dy) => {
      const s = this.mission?.surface;
      if (this.screen !== 'flight' || this.paused || !s) return;
      s.look(this.scene.inside(s) ? dx : 0, dy);
    };
    this.scene.mouse.onLock = () => this.notify();
    void this.prepare();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.raf = requestAnimationFrame(this.frame);
  }
  private async prepare() {
    try {
      const [land] = await Promise.all([this.mode === 'free' ? null : loadSite(SITES[this.mode]), this.scene.load(this.mode === 'mars')]);
      if (this.gone) return;
      if (land) {
        this.scene.show(land);
        await this.scene.warm();
        if (this.gone) return;
        this.land = land;
        this.backdrop();
      }
      this.models = true;
    } catch {
      this.error = 'The landing site could not be loaded. Check your connection and reload the page.';
    }
    this.notify();
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    soundSynth.hush();
    this.scene.dispose();
  }
  get ready(): boolean {
    return this.models && (this.mode === 'free' || !!this.land);
  }

  // ------------------------------------------------------------ flow

  private moonSite(): Site {
    const { site, file } = this.land!;
    return { ...site, aim: [file.aim[0], file.aim[1]], earth: file.earth! };
  }
  private worldSite(): ExSite {
    return { ...this.land!.site, world: this.land!.file.world!, relic: this.relic };
  }
  /** The title shows the lander, or the rover, standing at the site. */
  private backdrop() {
    if (this.mode === 'free') {
      this.mission = null;
      return;
    }
    const m = this.mode === 'moon' ? new MoonMission('cadet', this.moonSite()) : new Expedition('mars', 'cadet', this.worldSite());
    if (m instanceof MoonMission) m.step = 'liftoff';
    else m.parked();
    m.landed = [0, 0];
    m.craft.p = [0, this.land!.site.ground.height(0, 0) + (this.mode === 'moon' ? 0.2 : 0), 0];
    this.mission = m;
  }
  start(assist: Assist) {
    if (this.mode === 'free') {
      if (this.retry) this.resume(this.retry);
      return;
    }
    this.begin(this.mode === 'moon' ? new MoonMission(assist, this.moonSite(), rules()) : new Expedition('mars', assist, this.worldSite(), rules()), null);
  }
  resume(from: Checkpoint) {
    this.begin(this.mode === 'moon' ? MoonMission.restore(from.state as MoonSnapshot, this.moonSite(), rules()) : Expedition.restore(from.state as ExSnapshot, this.worldSite(), rules()), from);
  }
  /** Free flight: builds the ground at the chosen place and arrives above it. */
  async travel(order: SiteOrder, place: string, assist: Assist, relic?: RelicId) {
    if (this.curtain) return;
    soundSynth.init();
    this.error = null;
    this.curtain = `Building the ground at ${place} from ${WORLDS[order.world].name === 'Moon' ? 'the Moon' : WORLDS[order.world].name}’s height map`;
    this.hidden = Infinity;
    this.notify();
    try {
      const [land] = await Promise.all([buildSite(order), relic && this.scene.loadRelic()]);
      if (this.gone) return;
      this.mission = null;
      this.scene.show(land);
      await this.scene.warm();
      if (this.gone) return;
      this.land = land;
      this.place = place;
      this.relic = relic;
      const m = new Expedition('free', assist, this.worldSite(), rules());
      this.begin(m, { label: 'Orbit', state: m.snapshot() });
    } catch {
      this.error = 'The ground could not be built. Check your connection and try again.';
      this.curtain = null;
      this.notify();
    }
  }
  title() {
    this.scene.mouse.release();
    this.screen = 'title';
    this.paused = false;
    this.curtain = null;
    this.silence();
    this.backdrop();
    this.notify();
  }
  private begin(m: Mission, from: Checkpoint | null) {
    soundSynth.init();
    this.mission = m;
    this.retry = from;
    this.screen = 'flight';
    this.paused = this.walking = false;
    this.curtain = null;
    this.aftermath = null;
    this.lastStep = null;
    this.lastDone = this.done(m);
    this.lastLog = m.log.length;
    this.stride = m.surface?.walker.walked ?? 0;
    this.keys.clear();
    this.silence();
    this.notify();
  }
  private silence() {
    this.hum = -1;
    this.work = 0;
    soundSynth.hush();
  }
  private done(m: Mission): number {
    return m.surface?.goals.filter((g) => g.done).length ?? 0;
  }

  /** What SPACE and the large button do now. */
  next(): Order | null {
    const m = this.mission;
    if (!m || this.curtain) return null;
    const act = () => {
      if (m.action()) soundSynth.playClick();
    };
    if (m.step === 'surface') return this.nextOnGround(m, act);
    const space = (label: string, ready = true, run = act): Order => ({ label, ready, key: 'Space', run });
    const cadet = m.assist === 'cadet';
    const skip = (to: number): Order => ({ label: m.warp < to ? 'Skip ahead' : 'Normal speed', ready: false, key: 'Space', run: () => { m.warp = m.warp < to ? to : 1; } });
    const computer = (): Order => ({ label: 'Let the computer land', ready: false, key: 'Space', run: () => m.swapPilot() });
    const settle = (): Order => {
      if (m.pilot !== 'auto') return computer();
      const steep = m.slopeAt(...m.target) >= FLAT || (m instanceof Expedition && m.crowded(...m.target));
      return steep || m.clearance < SLOW_BELOW ? space('Find a flat spot', steep) : skip(3);
    };
    if (m instanceof MoonMission) {
      switch (m.step) {
        case 'undock':
          return space('Undock', true, () => { act(); soundSynth.playStageSep(); });
        case 'transfer':
          return m.gap < 3 ? skip(4) : space('Go down to low orbit', true, () => { m.warp = 1; this.pass('Half a day later, 15 km above the Moon', act); });
        case 'ignition':
          return space('Fire the engines', m.toIgnition < 6);
        case 'braking':
        case 'ascent':
          return skip(60);
        case 'approach':
          return settle();
        case 'docking':
          return skip(6);
        case 'liftoff':
          return space('Lift off');
        default:
          return null;
      }
    }
    switch (m.step) {
      case 'orbit':
        return space(m.kind === 'mars' ? 'Enter the air' : 'Go down');
      case 'entry':
        return cadet || m.mach > m.rules.mach ? skip(24) : space('Open the parachute');
      case 'chute':
        return cadet || m.clearance > 2_900 ? skip(12) : space('Drop and light the rockets', m.clearance < 2_500);
      case 'braking':
      case 'climb':
        return skip(12);
      case 'approach':
        if (m.cruise !== null) return space('Land here');
        return settle();
      case 'aboard':
        return space('Take off');
      default:
        return null;
    }
  }
  private nextOnGround(m: Mission, act: () => void): Order | null {
    const s = m.surface!;
    if (s.alert) return null;
    if (s.sampling > 0) return { label: 'Skip ahead', ready: false, key: 'Space', run: () => { s.sampling = 0.001; } };
    if (s.drill?.auto) return { label: m.warp < DRILL_WARP ? 'Drill faster' : 'Normal speed', ready: false, key: 'Space', run: () => { m.warp = m.warp < DRILL_WARP ? DRILL_WARP : 1; } };
    if (s.drill) return { label: 'Hold to drill', ready: true, key: 'Space', run: () => {} };
    if (s.race && !s.race.done) return s.rover.tipped ? { label: 'Set the rover upright', ready: true, key: 'Space', run: act } : null;
    const { kind } = s.intent;
    const go = (label: string): Order => ({ label, ready: true, key: 'Space', run: () => { act(); this.walking = false; } });
    if (kind === 'right') return go('Set the rover upright');
    if (this.mode === 'free') {
      if (s.atFind) return go('Take the sample');
      if (s.atRelic) return go(`Look at ${RELICS[s.relic!.id].craft}`);
      if (s.remote) return go('Back to yourself');
      if (!s.manned) return go('Back to the cabin');
      if (s.riding) return go('Get off');
      if (s.nearRover) return go('Get on the rover');
      return go((m as Expedition).atShip ? 'Climb aboard' : 'Take a sample');
    }
    if (kind === 'ride') return go('Get on the rover');
    if (kind === 'leave') return go('Get off');
    if (kind === 'act') return go(TASKS[s.goal!.id].verb);
    if (kind === 'none') return null;
    const label = kind === 'aim' ? 'Turn to Earth' : kind === 'drive' ? 'Drive there' : 'Walk there';
    if (this.walking) return { label: m.warp < TRAVEL_WARP ? 'Skip ahead' : 'Normal speed', ready: false, key: 'Space', run: () => { m.warp = m.warp < TRAVEL_WARP ? TRAVEL_WARP : 1; } };
    return { label, ready: true, key: 'Space', run: () => { this.walking = true; } };
  }
  /** Smaller choices beside the main one. */
  extras(): Order[] {
    const m = this.mission;
    const list: Order[] = [];
    if (!m || this.curtain) return list;
    const s = m.surface;
    const add = (label: string, key: string, run: () => void, ready = false) => list.push({ label, key, run, ready });
    const faster = () => add(m.warp > 1 ? 'Normal time' : `${FAST}× time`, 'N', () => { m.warp = m.warp > 1 ? 1 : FAST; }, m.warp > 1);
    if (m.step === 'approach') add(m.pilot === 'auto' ? 'Fly by hand' : 'Let the computer land', 'G', () => m.swapPilot());
    if (m.step === 'approach' && m.pilot === 'auto' && m.clearance > SLOW_BELOW && this.next()?.ready) faster();
    if (m.step === 'surface' && s && !s.busy) {
      if (s.other && !s.remote) add('Drive the robot', 'Q', () => s.swap());
      if (this.mode !== 'free' && s.spec.crewed && s.goal?.id !== 'rover' && s.intent.kind !== 'leave' && s.intent.kind !== 'ride' && (s.riding || s.nearRover)) add(s.riding ? 'Get off' : 'Get on', 'E', () => s.mount());
      if (s.riding && s.spec.crewed) add(s.race && !s.race.done ? 'Stop the race' : 'Race', 'T', () => { if (s.race && !s.race.done) s.race = null; else s.startRace(); });
      if (s.riding && !(s.race && !s.race.done)) faster();
    }
    if (m instanceof Expedition && m.kind === 'free') {
      if (m.step === 'aboard') add(m.site.world === 'venus' ? 'Send out the robot' : 'Go outside', 'E', () => m.goOutside());
      if (m.step === 'aboard' || (m.step === 'approach' && m.cruise !== null)) add('Leave this world', 'L', () => m.leave());
    }
    return list;
  }
  run() {
    if (this.screen !== 'flight' || this.paused) return;
    this.next()?.run();
    this.notify();
  }
  decide(choice: number) {
    const m = this.mission;
    const kind = m?.surface?.alert;
    if (!m || !kind) return;
    m.surface!.decide(choice);
    m.log.push({ text: ALERTS[kind].answers[choice], tone: choice === 0 ? 'info' : 'bad' });
    soundSynth.playClick();
    this.notify();
  }
  /** The view can be moved without holding a button, as in most games. */
  toggleMouse() {
    if (this.screen === 'flight' && !this.paused) this.scene.mouse.toggle();
  }
  /** Where a person or a mast has eyes to look through. */
  get seat(): boolean {
    const v = this.mission?.view;
    return v === 'walk' || v === 'ride' || v === 'land';
  }
  toggleFirst() {
    if (this.seat) this.scene.swapView();
    this.notify();
  }
  lights() {
    const m = this.mission;
    if (m?.step !== 'surface' || this.paused) return;
    m.surface!.toggleLights();
    soundSynth.playSwitch();
    this.notify();
  }
  stance() {
    const m = this.mission;
    if (m?.step !== 'surface' || this.paused) return;
    m.surface!.nextStance();
    this.notify();
  }
  setMode(i: number) {
    const s = this.mission?.surface;
    if (s?.riding && MODES[i]) s.rover.mode = MODES[i];
  }
  private pass(text: string, then: () => void) {
    this.curtain = text;
    this.hidden = 2.4;
    then();
  }

  togglePause() {
    if (this.screen !== 'flight') return;
    this.paused = !this.paused;
    if (this.paused) this.scene.mouse.release();
    this.keys.clear();
    this.silence();
    this.notify();
  }
  hold(key: Pad, on: boolean) {
    if (on) this.keys.add(key);
    else this.keys.delete(key);
  }

  // ------------------------------------------------------------ input

  private onKeyDown = (e: KeyboardEvent) => {
    // The key that starts the mission gives no order yet.
    if (this.screen === 'title') return startWithSpace(e);
    if (e.ctrlKey || e.metaKey || e.altKey || this.screen !== 'flight') return;
    const k = codeOf(e);
    if (this.paused && k !== 'Escape' && k !== 'KeyP') return;
    if (k === 'Space' && !e.repeat && (this.aftermath !== null || (this.curtain && this.hidden < Infinity))) {
      e.preventDefault();
      this.curtain = null;
      if (this.aftermath !== null) this.aftermath = 0;
      return this.notify();
    }
    if (FLIGHT_KEYS.has(k)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(k);
    const s = this.mission?.step === 'surface' ? this.mission.surface : null;
    const next = this.next();
    const extra = this.extras().find((o) => `Key${o.key}` === k);
    const digit = /^Digit([1-4])$/.exec(k);
    if (k === 'Escape' || k === 'KeyP' || k === 'KeyO') this.togglePause();
    else if (s?.alert && (k === 'Space' || digit)) this.decide(digit ? Math.min(2, Number(digit[1]) - 1) : 0);
    else if (digit) this.setMode(Number(digit[1]) - 1);
    else if (next && (next.key === k || `Key${next.key}` === k)) this.run();
    else if (extra) extra.run();
    else if (k === 'KeyF') this.lights();
    else if (k === 'KeyC') this.stance();
    else if (k === 'KeyJ') s?.hop();
    else if (k === 'KeyV') this.toggleFirst();
    else if (k === 'ShiftLeft' || k === 'ShiftRight') this.toggleMouse();
    if (MOVES.includes(k)) this.walking = false;
    this.notify();
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(codeOf(e));
    // A focused button would otherwise be clicked by the same key that flies the ship.
    if (e.code === 'Space' && this.screen === 'flight' && !this.paused) e.preventDefault();
  };
  private onBlur = () => this.keys.clear();

  private input(m: Mission, dt: number): MoonInput {
    const on = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const ahead = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown');
    const right = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft');
    const input: MoonInput = { x: ahead, z: right, rise: on('KeyR') - on('KeyF'), walk: ahead, drill: on('Space') === 1 };
    const { scene } = this;
    if (m.step === 'approach') {
      // Ahead and right as seen on the screen, whichever way the camera is turned.
      const [cos, sin] = [Math.cos(scene.bearing), Math.sin(scene.bearing)];
      [input.x, input.z] = [ahead * cos - right * sin, ahead * sin + right * cos];
    }
    const s = m.step === 'surface' ? m.surface : null;
    if (!s) return input;
    s.boost = on('KeyR') === 1;
    if (this.walking && !['walk', 'drive', 'aim'].includes(s.intent.kind)) this.walking = false;
    if (this.walking) {
      [input.walk, input.z] = s.lead(dt);
      if (!s.riding) scene.bearing += wrap(s.walker.yaw - scene.bearing) * (1 - Math.exp(-3 * dt));
    } else if (!s.riding) this.onFoot(s, input, ahead, right, dt);
    return input;
  }
  /** Walking is relative to the camera. With a free mouse the astronaut turns to where they go; otherwise they face ahead and sidestep. */
  private onFoot(s: Surface, input: MoonInput, ahead: number, right: number, dt: number) {
    const { scene } = this;
    if (scene.inside(s)) {
      scene.bearing = s.walker.yaw;
      if (scene.mouse.locked) [input.side, input.z] = [right, 0];
      return;
    }
    input.z = 0;
    if (scene.mouse.locked) {
      input.side = right;
      input.face = scene.bearing;
    } else if (ahead || right) {
      input.walk = 1;
      input.face = scene.bearing + Math.atan2(right, ahead);
      scene.bearing += right * 0.9 * dt;
    }
  }

  // ------------------------------------------------------------ frame

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.curtain) {
      this.hidden -= dt;
      if (this.hidden <= 0) this.curtain = null;
    }
    const m = this.mission;
    if (this.screen === 'title') soundSynth.playMusic('menu');
    else if (m && m.step !== 'done') soundSynth.playMusic(MUSIC[m.step] ?? 'space');
    if (!m) return;
    if (this.screen === 'flight' && !this.paused) {
      if (!this.curtain) {
        const before = m.step;
        const busy = this.walking || !!m.surface?.drill;
        const input = this.input(m, dt);
        m.advance(dt, input);
        if ((m.step === 'surface' && !m.surface!.drill && !this.walking && (busy || !m.surface!.riding)) || (m.step === 'approach' && m.clearance < SLOW_BELOW)) m.warp = 1;
        if (before === 'ascent' && m.step === 'docking') this.pass('Half a day later, back at Orion', () => {});
      }
      this.logAge += dt;
      this.track(m);
      this.sound(m);
      if (this.aftermath !== null) {
        this.aftermath -= dt;
        if (this.aftermath <= 0) this.close(m);
      }
    }
    this.scene.offset = this.screen === 'title' ? 0.2 : this.screen === 'debrief' && window.innerWidth > 900 ? -0.18 : 0;
    if (m.surface?.alert) this.scene.mouse.release();
    this.scene.update(m, this.paused ? 0 : dt, this.screen === 'title');
    this.uiAge += dt;
    if (this.uiAge > 0.05) {
      this.uiAge = 0;
      if (this.screen === 'flight') this.notify();
    }
  };
  private close(m: Mission) {
    if (this.mode === 'free' && m.result!.success) this.title();
    else {
      this.screen = 'debrief';
      this.notify();
    }
  }
  private keep(label: string, m: Mission) {
    this.retry = { label, state: m.snapshot() };
    this.saved = { ...this.saved, checkpoint: this.retry };
    save(this.mode, this.saved);
  }

  private track(m: Mission) {
    if (m.result) {
      if (this.aftermath === null) this.finish(m);
      return;
    }
    if (m.step !== this.lastStep) {
      const label = CHECKPOINTS[this.mode][m.step];
      if (label && this.lastStep !== null) this.keep(label, m);
      if ((m.step === 'surface' || (m.step === 'aboard' && this.lastStep === 'approach')) && this.lastStep !== null && this.lastStep !== 'aboard') {
        soundSynth.playSuccess();
        this.visit(m);
      }
      this.lastStep = m.step;
    }
    this.lap(m);
    const gate = m.surface?.race?.next ?? 0;
    if (gate > this.gate) soundSynth.playClick();
    this.gate = gate;
    // Work outside takes minutes, so every finished task is saved.
    const done = this.done(m);
    if (done > this.lastDone && m.step === 'surface' && !m.surface!.busy) {
      this.lastDone = done;
      soundSynth.playSuccess();
      if (this.mode !== 'free') this.keep(CHECKPOINTS[this.mode].surface, m);
    }
    if (m instanceof Expedition && m.found.some((id) => !this.saved.notes.includes(id))) {
      this.saved = { ...this.saved, notes: [...new Set([...this.saved.notes, ...m.found])] };
      save(this.mode, this.saved);
      soundSynth.playSuccess();
    }
    if (m.log.length !== this.lastLog) {
      if (m.log[m.log.length - 1].tone === 'bad') soundSynth.playCautionAlarm();
      this.lastLog = m.log.length;
      this.logAge = 0;
    }
  }
  /** Keeps the best time of a finished race. */
  private lap(m: Mission) {
    const r = m.surface?.race;
    if (!r?.done || r === this.lapped) return;
    this.lapped = r;
    const best = this.saved.laps[this.place];
    const record = best === undefined || r.time < best;
    m.log.push({ text: `${r.time.toFixed(1)} seconds.${record ? ' That is the best time here.' : ` The best is ${best.toFixed(1)}.`} T races again.`, tone: 'info' });
    if (record) {
      this.saved = { ...this.saved, laps: { ...this.saved.laps, [this.place]: r.time } };
      save(this.mode, this.saved);
    }
    soundSynth.playSuccess();
  }
  private visit(m: Mission) {
    if (!(m instanceof Expedition) || m.kind !== 'free' || this.saved.visited.includes(m.site.world)) return;
    this.saved = { ...this.saved, visited: [...this.saved.visited, m.site.world] };
    save(this.mode, this.saved);
  }
  private finish(m: Mission) {
    const r = m.result!;
    this.silence();
    this.scene.mouse.release();
    if (r.success) {
      soundSynth.playSuccess();
      if (this.mode !== 'free') {
        this.saved = { ...this.saved, best: counts(m.rules) ? { ...this.saved.best, [m.assist]: Math.max(this.saved.best[m.assist] ?? 0, r.score) } : this.saved.best, checkpoint: null };
        save(this.mode, this.saved);
      }
    } else if (r.cause !== 'missed' && r.cause !== 'stranded') soundSynth.playCrash();
    this.aftermath = r.success ? 2 : 3.6;
    this.notify();
  }

  /** Sound reaches the crew only through the structure, so engines hum and boots thump. */
  private sound(m: Mission) {
    const s = m.step === 'surface' ? m.surface : null;
    const level = this.curtain ? 0 : m.craft.throttle * 0.34;
    const digs = !!s?.drill?.running || (!!s?.riding && s.sampling > 0);
    const speed = s?.riding ? Math.abs(s.rover.v) : 0;
    // Web Audio queues every change, so only real changes are sent.
    const work = digs ? -1 : Math.round(speed * 5) / 5;
    if (work !== this.work) {
      this.work = work;
      soundSynth.setHum('drill', digs ? 0.3 : 0);
      soundSynth.setHum('motor', work > 0 ? Math.min(0.5, 0.15 + speed * 0.08) : 0, 0.7 + Math.min(1, speed * 0.12));
    }
    if (Math.abs(level - this.hum) >= 0.02 || (level > 0) !== (this.hum > 0)) {
      this.hum = level;
      soundSynth.resetAtmosphere();
      soundSynth.setThrustVolume(level);
    }
    const shock = s?.shock ?? 0;
    if (shock > this.shock + 0.05) soundSynth.playBump(shock);
    this.shock = shock;
    if (s && !s.riding && s.walker.walked - this.stride > 1.5) {
      this.stride = s.walker.walked;
      soundSynth.playStep();
    }
  }
}
