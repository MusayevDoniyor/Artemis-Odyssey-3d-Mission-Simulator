import { Cabin } from '../dock/cabin';
import { loadSaved, save, type Saved } from '../moon/store';
import { clamp } from '../sim/artemis2/constants';
import { Dive, type GiantId } from '../sim/world/giants';
import { DiveScene } from './scene';

const FAST = 40;

export class DiveEngine extends Cabin<Dive, DiveScene> {
  saved: Saved = loadSaved('free');
  best: Saved = loadSaved('dive');
  fast = true;
  /** The hot part of the fall, at three times the usual pace. */
  private rush = false;
  protected readonly music = 'descent';

  constructor(canvas: HTMLCanvasElement, id: GiantId, notify: () => void) {
    super(new Dive(id), new DiveScene(canvas), notify);
  }
  start() {
    this.fast = true;
    this.rush = false;
    this.begin(new Dive(this.mission.id));
  }
  title() {
    this.show(new Dive(this.mission.id), 'title');
  }
  steer(dir: number) {
    this.mission.steer(dir);
    this.notify();
  }
  cut() {
    if (this.mission.step === 'sink' && this.mission.action()) this.notify();
  }
  /** Lets go at an angle the forecast warns about. */
  risk() {
    if (this.mission.release()) this.notify();
  }
  toggleSpeed() {
    this.fast = !this.fast;
    this.notify();
  }
  next(): string | null {
    const m = this.mission;
    switch (m.step) {
      case 'aim': return m.plan.ok ? 'Drop the probe' : 'Find a safe angle';
      case 'chute': return 'Open the parachute';
      case 'shield': return 'Drop the heat shield';
      case 'sink': if (m.cutNow) return 'Cut the parachute';
      // falls through
      case 'entry': return this.rush ? 'Normal speed' : 'Skip ahead';
      case 'plunge': return this.fast ? 'Normal speed' : 'Skip ahead';
      default: return null;
    }
  }
  protected due(): boolean {
    return this.mission.step !== 'sink' || this.mission.cutNow;
  }
  protected hurry() {
    if (this.mission.step === 'entry') this.rush = !this.rush;
    if (this.mission.step === 'sink' || this.mission.step === 'plunge') this.fast = !this.fast;
  }
  protected key(code: string) {
    if (code === 'KeyA' || code === 'ArrowLeft') this.steer(-1);
    if (code === 'KeyD' || code === 'ArrowRight') this.steer(1);
    if (code === 'KeyF' && !this.mission.plan.ok) this.risk();
    if (code === 'KeyF') this.cut();
    if (code === 'KeyN') this.toggleSpeed();
  }
  protected step(dt: number) {
    const m = this.mission;
    const falling = m.step === 'sink' || m.step === 'plunge';
    m.warp = m.step === 'entry' ? (m.load < 3 ? 14 : m.load < m.peak * 0.5 ? 6 : 3) * (this.rush ? 3 : 1) : falling && this.fast ? FAST : 1;
    m.advance(dt);
  }
  protected draw(dt: number) {
    this.scene.update(this.mission, dt);
  }
  protected noise(): number {
    const m = this.mission;
    return m.step === 'aim' || m.step === 'done' ? 0 : clamp((m.air.rho * m.s.v ** 2) / 40_000, 0.03, 0.8);
  }
  protected finished() {
    const { id, result } = this.mission;
    if (!result!.success) return;
    this.best = { ...this.best, visited: [...new Set([...this.best.visited, id])], best: { cadet: Math.max(this.best.best.cadet ?? 0, result!.score) } };
    save('dive', this.best);
    this.saved = { ...this.saved, visited: [...new Set([...this.saved.visited, id])] };
    save('free', this.saved);
  }
}
