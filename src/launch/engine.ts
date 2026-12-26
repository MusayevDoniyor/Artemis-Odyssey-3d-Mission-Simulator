import { Cabin } from '../dock/cabin';
import { soundSynth } from '../game/audio';
import { bestOf, keepBest } from '../hangar/store';
import { Launch } from '../sim/rocket/launch';
import type { RocketSpec } from '../sim/rocket/spec';
import { RocketScene } from './scene';

const SPEEDS = [1, 2, 4, 10];

export class LaunchEngine extends Cabin<Launch, RocketScene> {
  private beep = 0;
  protected readonly music = 'launch';

  constructor(canvas: HTMLCanvasElement, readonly spec: RocketSpec, notify: () => void) {
    super(new Launch(spec), new RocketScene(canvas, spec), notify);
  }
  start() {
    this.begin(new Launch(this.spec));
  }
  title() {
    this.show(new Launch(this.spec), 'title');
  }
  next(): string | null {
    const m = this.mission;
    if (m.result) return null;
    if (!m.flying) return m.count === null ? 'Launch' : 'Skip the count';
    return { boosters: 'Drop the boosters', stage: 'Separate the stage', none: m.warp < SPEEDS[SPEEDS.length - 1] ? 'Skip ahead' : 'Normal speed' }[m.flight.order ?? 'none'];
  }
  protected ordered() {
    if (this.mission.flying) soundSynth.playStageSep();
  }
  protected hurry() {
    const m = this.mission;
    if (!m.flying) m.count = Math.min(m.count ?? 0, 1);
    else m.warp = m.warp < SPEEDS[SPEEDS.length - 1] ? SPEEDS[SPEEDS.length - 1] : 1;
  }
  faster() {
    const m = this.mission;
    m.warp = SPEEDS[(SPEEDS.indexOf(m.warp) + 1) % SPEEDS.length];
    this.notify();
  }
  toggleAutopilot() {
    this.mission.swapPilot();
    this.notify();
  }
  toggleFirst() {
    this.scene.first = !this.scene.first;
    this.notify();
  }
  protected key(code: string) {
    if (code === 'KeyN') this.faster();
    if (code === 'KeyG') this.toggleAutopilot();
    if (code === 'KeyV') this.toggleFirst();
  }
  protected step(dt: number) {
    const m = this.mission;
    m.advance(dt, { turn: this.on('KeyD', 'ArrowRight') - this.on('KeyA', 'ArrowLeft'), throttle: this.on('KeyW', 'ArrowUp') - this.on('KeyS', 'ArrowDown') });
    const left = m.count === null ? 0 : Math.ceil(m.count);
    if (left !== this.beep) {
      if (left) soundSynth.playCountdownBeep(false);
      if (left === 2) soundSynth.playIgnitionRoar();
      this.beep = left;
    }
  }
  protected draw(dt: number) {
    this.scene.lift = this.screen === 'flight' ? 0.04 : 0;
    this.scene.follow(this.mission, dt);
  }
  /** The roar fades with the air that carries it. */
  protected noise(): number {
    const f = this.mission.flight;
    if (!this.mission.flying || f.coast > 0 || (f.prop[f.stage] === 0 && !f.strapProp)) return 0;
    return 0.12 + 0.55 * f.throttle * Math.exp(-f.altitude / 12_000);
  }
  protected finished() {
    const r = this.mission.result!;
    if (r.success) keepBest(this.spec.id, Math.max(bestOf(this.spec.id) ?? 0, r.score));
  }
}
