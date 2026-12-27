import { codeOf } from '../game/keys';
import { startWithSpace } from '../game/start';
import { soundSynth, type MusicTrackId } from '../game/audio';
import type { MouseLook } from '../game/look';

export interface CabinMission {
  log: Array<{ text: string; tone: 'info' | 'bad' }>;
  result: { success: boolean } | null;
  warp: number;
  action(): boolean;
}
export interface CabinScene {
  /** Shifts the picture sideways by this share of the width, to leave room for text. */
  offset: number;
  onGraphicsLost: (() => void) | null;
  readonly mouse: MouseLook;
  load(): Promise<void>;
  resize(w: number, h: number): void;
  dispose(): void;
}
const KEYS = new Set(['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** Clock, keys, sound and screens shared by the short missions. React only reads from it. */
export abstract class Cabin<M extends CabinMission, S extends CabinScene> {
  screen: 'title' | 'flight' | 'debrief' = 'title';
  paused = false;
  ready = false;
  error: string | null = null;
  /** Text shown while hours or days pass. */
  curtain: string | null = null;
  logAge = 0;
  protected readonly music: MusicTrackId = 'space';
  protected keys = new Set<string>();
  private raf = 0;
  private last = 0;
  private uiAge = 0;
  private hidden = 0;
  private lastLog = 0;
  private after: number | null = null;
  private hum = -1;

  constructor(public mission: M, readonly scene: S, protected notify: () => void) {
    scene.onGraphicsLost = () => this.fail('The graphics card ran out of memory. Close other tabs and reload.');
    scene.load().then(() => {
      this.ready = true;
      this.notify();
    }, () => this.fail('The spacecraft could not be loaded. Check your connection and reload the page.'));
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.raf = requestAnimationFrame(this.frame);
  }
  /** Moves the mission by real seconds. */
  protected abstract step(dt: number): void;
  protected abstract draw(dt: number): void;
  /** Loudness of the background noise now, 0 to 1. */
  protected abstract noise(): number;
  protected abstract finished(): void;
  /** Keys beyond pause and the main button. */
  protected abstract key(code: string): void;
  /** Name of the next order, or null when there is none. */
  abstract next(): string | null;
  protected ordered(): void {}
  /** False while the next order would come too early. */
  protected due(): boolean {
    return true;
  }
  /** What the main button does while there is no order to give. */
  protected hurry(): void {}

  private fail(text: string) {
    this.error = text;
    this.notify();
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    soundSynth.hush();
    this.scene.dispose();
  }
  protected begin(mission: M) {
    soundSynth.init();
    this.show(mission, 'flight');
  }
  protected show(mission: M, screen: 'title' | 'flight') {
    this.mission = mission;
    this.screen = screen;
    this.scene.mouse.release();
    this.paused = false;
    this.curtain = this.after = null;
    this.lastLog = 0;
    this.keys.clear();
    this.quiet();
    this.notify();
  }
  protected pass(text: string) {
    this.curtain = text;
    this.hidden = 2.8;
  }
  togglePause() {
    if (this.screen !== 'flight') return;
    this.paused = !this.paused;
    if (this.paused) this.scene.mouse.release();
    this.keys.clear();
    this.quiet();
    this.notify();
  }
  hold(code: string, on: boolean) {
    if (on) this.keys.add(code);
    else this.keys.delete(code);
  }
  protected on(...codes: string[]): number {
    return codes.some((c) => this.keys.has(c)) ? 1 : 0;
  }
  run() {
    if (this.screen !== 'flight' || this.paused) return;
    if (this.curtain || this.after !== null) {
      this.curtain = null;
      if (this.after !== null) this.after = 0;
    } else if (!this.next()) return;
    else if (this.due() && this.mission.action()) {
      soundSynth.playClick();
      this.ordered();
    } else this.hurry();
    this.notify();
  }
  private quiet() {
    this.hum = -1;
    soundSynth.hush();
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // The key that starts the mission gives no order yet.
    if (this.screen === 'title') return startWithSpace(e);
    if (e.ctrlKey || e.metaKey || e.altKey || this.screen !== 'flight') return;
    const k = codeOf(e);
    if (this.paused && k !== 'Escape' && k !== 'KeyP') return;
    if (KEYS.has(k)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(k);
    if (k === 'Space') this.run();
    else if (k === 'Escape' || k === 'KeyP' || k === 'KeyO') this.togglePause();
    else if (k === 'ShiftLeft' || k === 'ShiftRight') this.scene.mouse.toggle();
    else this.key(k);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(codeOf(e));
    // A focused button would otherwise be clicked by the same key that flies the ship.
    if (e.code === 'Space' && this.screen === 'flight' && !this.paused) e.preventDefault();
  };
  private onBlur = () => this.keys.clear();

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.screen === 'flight' && !this.paused) {
      if (this.curtain) {
        this.hidden -= dt;
        if (this.hidden <= 0) this.curtain = null;
      } else this.step(dt);
      this.logAge += dt;
      this.watch();
      if (this.after !== null && (this.after -= dt) <= 0) {
        this.after = null;
        this.screen = 'debrief';
        this.scene.mouse.release();
        this.notify();
      }
    }
    soundSynth.playMusic(this.screen === 'title' ? 'menu' : this.music);
    this.scene.offset = this.screen === 'title' ? 0.2 : this.screen === 'debrief' && window.innerWidth > 900 ? -0.18 : 0;
    if (this.ready) this.draw(this.paused ? 0 : dt);
    this.uiAge += dt;
    if (this.uiAge > 0.05) {
      this.uiAge = 0;
      if (this.screen === 'flight') this.notify();
    }
  };
  private watch() {
    const m = this.mission;
    if (m.log.length !== this.lastLog) {
      if (m.log[m.log.length - 1].tone === 'bad') soundSynth.playCautionAlarm();
      this.lastLog = m.log.length;
      this.logAge = 0;
    }
    const level = this.curtain ? 0 : Math.round(this.noise() * 20) / 20;
    if (level !== this.hum) {
      this.hum = level;
      soundSynth.resetAtmosphere();
      soundSynth.setThrustVolume(level);
    }
    if (!m.result || this.after !== null) return;
    this.quiet();
    this.after = m.result.success ? 1.6 : 3;
    if (m.result.success) soundSynth.playSuccess();
    else soundSynth.playCrash();
    this.finished();
  }
}
