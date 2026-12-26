/** A launch as the player sees it: countdown, autopilot, orders and the report at the end. */
import { clamp } from '../artemis2/constants';
import { RULES, type Rules } from '../common/rules';
import { plan, RocketFlight, steer, type Controls, type Failure } from './flight';
import { massAbove, type RocketSpec } from './spec';

export const COUNTDOWN = 6;
/** Seconds an order may wait before the autopilot gives it. */
const PATIENCE = 4;

export class Launch {
  flight: RocketFlight;
  autopilot = true;
  /** Seconds to liftoff, or null before the count starts and after it ends. */
  count: number | null = null;
  flying = false;
  warp = 1;
  log: Array<{ text: string; tone: 'info' | 'bad' }> = [];
  result: { success: boolean; failure: Failure | null; score: number; rows: Array<{ label: string; value: string; points: number; max: number }> } | null = null;
  private late = 0;
  private told = new Set<string>();

  constructor(readonly spec: RocketSpec, rules: Rules = RULES.normal) {
    this.flight = new RocketFlight(spec, plan(spec, rules).turn, rules);
  }
  private say(text: string, tone: 'info' | 'bad' = 'info') {
    this.log.push({ text, tone });
  }
  private once(key: string, when: boolean, text: string) {
    if (!when || this.told.has(key)) return;
    this.told.add(key);
    this.say(text);
  }
  action(): boolean {
    const f = this.flight;
    if (this.result) return false;
    if (!this.flying) {
      if (this.count !== null) return false;
      this.count = COUNTDOWN;
      return true;
    }
    const what = f.order;
    if (!f.act()) return false;
    this.late = 0;
    this.say(what === 'boosters' ? 'Boosters away.' : `${this.spec.stages[f.stage - 1].name} away. ${this.spec.stages[f.stage].name} lights up.`);
    return true;
  }
  swapPilot(): void {
    this.autopilot = !this.autopilot;
    this.say(this.autopilot ? 'The autopilot steers.' : 'You steer. {A} and {D} tilt, {W} and {S} change the throttle.');
  }
  advance(dt: number, hands: Controls): void {
    if (this.result) return;
    if (!this.flying) {
      if (this.count === null) return;
      this.count -= dt;
      if (this.count > 0) return;
      this.count = null;
      this.flying = true;
      this.say('Liftoff.');
    }
    const f = this.flight;
    if (this.autopilot && (hands.turn || hands.throttle)) this.swapPilot();
    for (let left = dt * this.warp; left > 0 && !f.result; left -= 0.05) f.step(this.autopilot ? steer(f) : hands, Math.min(left, 0.05));
    this.once('sound', f.mach > 1, 'Faster than sound.');
    this.once('maxq', f.maxQ > 5_000 && f.q < f.maxQ * 0.97, 'Past the strongest wind.');
    this.once('space', f.altitude > 100_000, '100 km. This is space.');
    this.once('bare', this.spec.shed > 0 && !f.covered, 'The nose cover is gone. No air left to push on it.');
    if (f.order && this.autopilot) {
      this.late += dt;
      if (this.late > PATIENCE) this.action();
    }
    if (f.result) this.finish();
  }
  private finish(): void {
    const f = this.flight;
    const { success, failure } = f.result!;
    if (!success) {
      this.say(FAILED[failure!], 'bad');
      this.result = { success, failure, score: 0, rows: [] };
      return;
    }
    this.say('Engine off. You are in orbit.');
    const last = this.spec.stages.length - 1;
    const left = f.prop.slice(f.stage).reduce((a, b) => a + b, 0);
    const share = left / this.spec.stages[last].prop;
    const rows = [
      { label: 'Orbit', value: `${km(f.perigee)} × ${km(f.apogee)} km`, max: 40, points: Math.round(40 * clamp(1.25 - (f.apogee - f.perigee) / 1_500_000, 0.3, 1)) },
      { label: 'Fuel left for more', value: `${(left / 1000).toFixed(1)} t`, max: 30, points: Math.round(30 * clamp(share * 3, 0.2, 1)) },
      { label: 'Strongest push on the crew', value: `${f.maxG.toFixed(1)} g`, max: 30, points: Math.round(30 * clamp((8 - f.maxG) / 3, 0, 1)) },
    ];
    this.result = { success, failure: null, rows, score: rows.reduce((s, r) => s + r.points, 0) };
  }
  /** Share of the liftoff mass that reached orbit as payload. */
  get payloadShare(): number {
    const b = this.spec.straps;
    return this.spec.load.mass / (massAbove(this.spec, 0) + (b ? b.count * (b.dry + b.prop) : 0));
  }
  get orbital(): number {
    return Math.hypot(this.flight.vr, this.flight.vt);
  }
}
const km = (m: number) => Math.round(m / 1000).toLocaleString('en-US');
export const FAILED: Record<Failure, string> = {
  weak: 'The engines are too weak to lift it.',
  aero: 'The wind broke the rocket.',
  impact: 'The rocket fell back to Earth.',
  empty: 'Out of fuel before orbit.',
};
