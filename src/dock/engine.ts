import { soundSynth } from '../game/audio';
import { loadSaved, save, type Saved } from '../moon/store';
import { Docking } from '../sim/dock/docking';
import type { Assist } from '../sim/lunar/mission';
import { Cabin } from './cabin';
import { DockScene } from './scene';

const FAST = 4;
const backdrop = () => Object.assign(new Docking('cadet'), { p: [-7, 0, 0] });

export class DockEngine extends Cabin<Docking, DockScene> {
  saved: Saved = loadSaved('dock');

  constructor(canvas: HTMLCanvasElement, notify: () => void) {
    super(backdrop(), new DockScene(canvas), notify);
  }
  start(assist: Assist) {
    this.scene.inside = false;
    this.begin(new Docking(assist));
  }
  title() {
    this.show(backdrop(), 'title');
  }
  toggleView() {
    this.scene.inside = !this.scene.inside;
    this.notify();
  }
  toggleSpeed() {
    this.mission.warp = this.mission.warp > 1 ? 1 : FAST;
    this.notify();
  }
  next(): string | null {
    const { step, warp, result } = this.mission;
    if (this.curtain || result) return null;
    return ({ far: 'Start the approach', hold: 'Go for docking', docked: 'Open the hatch', inside: 'Undock' } as Partial<Record<string, string>>)[step] ?? (warp > 1 ? 'Normal speed' : 'Skip ahead');
  }
  protected hurry() {
    this.toggleSpeed();
  }
  protected ordered() {
    if (this.mission.step === 'inside') this.pass('Two hours later, the lander’s air, power and engines are checked');
    if (this.mission.step === 'leave') soundSynth.playStageSep();
  }
  protected key(code: string) {
    if (code === 'KeyC') this.toggleView();
    if (code === 'KeyN') this.toggleSpeed();
  }
  protected step(dt: number) {
    this.mission.advance(dt, {
      ahead: this.on('KeyW', 'ArrowUp') - this.on('KeyS', 'ArrowDown'),
      right: this.on('KeyD', 'ArrowRight') - this.on('KeyA', 'ArrowLeft'),
      up: this.on('KeyR') - this.on('KeyF'),
    });
  }
  protected draw(dt: number) {
    this.scene.update(this.mission, dt, this.screen === 'title');
  }
  protected noise(): number {
    return this.mission.firing.some((f) => Math.abs(f) > 0.05) ? 0.1 : 0;
  }
  protected finished() {
    const { result, assist } = this.mission;
    if (!result!.success) return;
    this.saved = { ...this.saved, best: { ...this.saved.best, [assist]: Math.max(this.saved.best[assist] ?? 0, result!.score) } };
    save('dock', this.saved);
  }
}
