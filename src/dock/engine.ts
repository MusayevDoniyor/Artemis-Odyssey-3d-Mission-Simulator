import { counts, rules } from '../game/level';
import { soundSynth } from '../game/audio';
import { loadSaved, save, type Saved } from '../moon/store';
import { Docking, TO_LANDER, TO_STATION } from '../sim/dock/docking';
import type { Assist } from '../sim/lunar/mission';
import { Cabin } from './cabin';
import { DockScene, type Place } from './scene';

const FAST = 4;
const MEETING = { dock: TO_LANDER, iss: TO_STATION };
const backdrop = (place: Place) => Object.assign(new Docking('cadet', MEETING[place]), { p: [-7, 0, 0] });

export class DockEngine extends Cabin<Docking, DockScene> {
  saved: Saved;

  constructor(canvas: HTMLCanvasElement, notify: () => void, readonly place: Place) {
    super(backdrop(place), new DockScene(canvas, place), notify);
    this.saved = loadSaved(place);
  }
  start(assist: Assist) {
    this.scene.inside = false;
    this.begin(new Docking(assist, MEETING[this.place], rules()));
  }
  title() {
    this.show(backdrop(this.place), 'title');
  }
  toggleView() {
    this.scene.inside = !this.scene.inside;
    this.notify();
  }
  next(): string | null {
    const { step, warp, result } = this.mission;
    if (this.curtain || result) return null;
    return ({ far: 'Start the approach', hold: 'Go for docking', docked: 'Open the hatch', inside: 'Undock' } as Partial<Record<string, string>>)[step] ?? (warp > 1 ? 'Normal speed' : 'Skip ahead');
  }
  protected hurry() {
    this.mission.warp = this.mission.warp > 1 ? 1 : FAST;
  }
  protected ordered() {
    if (this.mission.step === 'inside') {
      if (this.place === 'dock') this.pass('Two hours later, the lander’s air, power and engines are checked');
      else this.pass('Two hours later, you float to the big window');
    }
    if (this.mission.step === 'leave') {
      if (this.place === 'iss') this.pass('Eight days later, the work is done and the capsule is packed');
      soundSynth.playStageSep();
    }
  }
  protected key(code: string) {
    if (code === 'KeyC') this.toggleView();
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
    if (!result!.success || !counts(this.mission.rules)) return;
    this.saved = { ...this.saved, best: { ...this.saved.best, [assist]: Math.max(this.saved.best[assist] ?? 0, result!.score) } };
    save(this.place, this.saved);
  }
}
