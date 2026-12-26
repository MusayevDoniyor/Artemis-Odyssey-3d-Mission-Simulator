/**
 * The last metres between two craft in low Earth orbit. Craft on nearby orbits do not coast in straight
 * lines past each other: speeding up lifts you, slowing down drops you (Hill's equations).
 * x points toward the port, y away from Earth, z to the right.
 */
import { clamp, EARTH } from '../artemis2/constants';
import type { Vec } from '../lunar/lander';
import type { Assist } from '../lunar/mission';

export const ALTITUDE = 400_000;
/** Angular speed of the orbit, rad/s. */
export const N = Math.sqrt(EARTH.mu / (EARTH.radius + ALTITUDE) ** 3);
export const HOLD = 20;
/** What the docking ring can catch: closing speed and offset at contact. */
export const CATCH = { slow: 0.03, fast: 0.15, offset: 0.15 };
const CRASH = 0.5;

/** Who docks where. */
export interface Meeting {
  start: Vec;
  /** 1 when the port is ahead along the orbit, -1 when the craft waits in front of it and comes back. */
  way: 1 | -1;
  /** What the small thrusters do to the craft, m/s². */
  push: number;
  close: string;
  hatch: string;
}
/** Orion, 25 tonnes, and a Moon lander. */
export const TO_LANDER: Meeting = {
  start: [-120, 3.5, -6], way: 1, push: 0.035,
  close: 'Closing in. Both craft fly at 7.7 km/s, but between them only the difference counts.',
  hatch: 'Hatch open. Two of the crew float across into the lander.',
};
/** A crew capsule, 12.5 tonnes, and the front port of the International Space Station. */
export const TO_STATION: Meeting = {
  start: [-200, 7, -9], way: -1, push: 0.05,
  close: 'Closing in. The station crosses a whole country every minute, and you cross it together.',
  hatch: 'Hatch open. The crew of the station pulls you in.',
};

export type DockStep = 'far' | 'approach' | 'hold' | 'final' | 'latch' | 'docked' | 'inside' | 'leave' | 'done';
export interface DockInput {
  /** Toward the port, right, up: each -1 to 1. */
  ahead: number;
  right: number;
  up: number;
}
export const STILL: DockInput = { ahead: 0, right: 0, up: 0 };
export interface DockResult {
  success: boolean;
  score: number;
  rows: Array<{ label: string; value: string; points: number; max: number }>;
}

export class Docking {
  step: DockStep = 'far';
  /** The craft's docking ring as seen from the port: x is minus the distance left. */
  p: Vec;
  v: Vec = [0, 0, 0];
  /** Thrusters firing now, per axis. */
  firing: Vec = [0, 0, 0];
  time = 0;
  /** Speed change spent so far, m/s. */
  spent = 0;
  warp = 1;
  bounces = 0;
  contact: { speed: number; offset: number } | null = null;
  result: DockResult | null = null;
  log: Array<{ text: string; tone: 'info' | 'bad' }> = [];
  private wait = 0;

  constructor(readonly assist: Assist, readonly meeting: Meeting = TO_LANDER) {
    this.p = [...meeting.start];
  }

  get gap(): number {
    return Math.max(0, -this.p[0]);
  }
  get offset(): number {
    return Math.hypot(this.p[1], this.p[2]);
  }
  /** Fastest sensible closing speed here. */
  get limit(): number {
    return clamp(this.gap * 0.02, 0.1, 1.2);
  }
  get free(): boolean {
    return this.step === 'approach' || this.step === 'hold' || this.step === 'final';
  }

  /** The next order, if it is possible now. */
  action(): boolean {
    switch (this.step) {
      case 'far':
        this.step = 'approach';
        this.say(this.meeting.close);
        return true;
      case 'hold':
        this.step = 'final';
        this.say('Go for docking.');
        return true;
      case 'docked':
        this.step = 'inside';
        this.say(this.meeting.hatch);
        return true;
      case 'inside':
        this.step = 'leave';
        this.p = [0, 0, 0];
        this.v = [-0.12, 0, 0];
        this.say('Hooks open. Springs push the two craft apart.');
        return true;
      default:
        return false;
    }
  }
  advance(dt: number, input: DockInput = STILL): void {
    let left = dt * this.warp;
    while (left > 1e-9 && !this.result) {
      const h = Math.min(left, 0.05);
      this.tick(h, input);
      this.time += h;
      left -= h;
    }
  }

  private tick(h: number, input: DockInput): void {
    this.firing = [0, 0, 0];
    if (this.step === 'latch') {
      this.wait += h;
      // Shock absorbers take up the last motion, then twelve hooks close.
      this.p = this.p.map((v) => v * Math.exp(-h)) as Vec;
      if (this.wait > 6) {
        this.p = [0, 0, 0];
        this.v = [0, 0, 0];
        this.step = 'docked';
        this.warp = 1;
        this.say('Hard dock. Two craft fly as one.');
      }
      return;
    }
    if (this.step === 'leave') {
      this.fire([-0.8, 0, 0], h);
      this.coast(h);
      if (this.gap > 45) this.finish();
      return;
    }
    if (!this.free) return;
    const hand: Vec = [input.ahead, input.up, input.right];
    if (this.assist === 'cadet') {
      const want = this.guide();
      const auto = want.map((w, i) => clamp((w - this.v[i]) * 14, -1, 1));
      this.fire(hand.map((k, i) => k || auto[i]) as Vec, h);
    } else this.fire(hand, h);
    this.coast(h);
    if (this.step === 'approach' && this.gap < HOLD + 1 && Math.abs(this.v[0]) < 0.12) {
      this.step = 'hold';
      this.warp = 1;
      this.say('Holding at 20 metres. Check that everything lines up.');
    } else if (this.assist !== 'cadet' && this.step !== 'final' && this.gap < HOLD - 4) this.step = 'final';
    if (this.p[0] >= 0) this.touch();
  }
  /** Speeds the computer wants: toward the port, slower as it gets closer, and onto its axis. */
  private guide(): Vec {
    const goal = this.step === 'final' ? 0 : HOLD;
    const left = this.gap - goal;
    const ahead = this.step === 'final' ? (this.offset > 0.08 && this.gap < 4 ? 0 : clamp(left * 0.022, 0.08, 0.35)) : left > 2 ? clamp(left * 0.03, 0.2, 1.1) : clamp(left * 0.05, -0.3, 0.1);
    return [ahead, clamp(-this.p[1] * 0.06, -0.3, 0.3), clamp(-this.p[2] * 0.06, -0.3, 0.3)];
  }
  private fire(push: Vec, h: number): void {
    this.firing = push;
    for (let i = 0; i < 3; i++) {
      this.v[i] += push[i] * this.meeting.push * h;
      this.spent += Math.abs(push[i]) * this.meeting.push * h;
    }
  }
  private coast(h: number): void {
    const [x, y, z] = this.v;
    const turn = 2 * N * this.meeting.way;
    this.v = [x - turn * y * h, y + (3 * N * N * this.p[1] + turn * x) * h, z - N * N * this.p[2] * h];
    for (let i = 0; i < 3; i++) this.p[i] += this.v[i] * h;
  }
  private touch(): void {
    const speed = this.v[0];
    const { offset } = this;
    if (speed > CRASH) {
      this.contact = { speed, offset };
      this.say('Collision.', 'bad');
      this.step = 'done';
      this.result = { success: false, score: 0, rows: [] };
      return;
    }
    if (speed > CATCH.fast || speed < CATCH.slow || offset > CATCH.offset) {
      this.bounces++;
      this.p[0] = -0.01;
      this.v[0] = -Math.max(0.06, speed * 0.4);
      this.say(offset > CATCH.offset ? 'Missed the ring. Line up and try again.' : speed > CATCH.fast ? 'Too fast to latch. Back off and try again.' : 'Too slow to latch. Push a little harder.', 'bad');
      return;
    }
    this.contact = { speed, offset };
    this.step = 'latch';
    this.wait = 0;
    this.say('Contact and capture.');
  }
  private finish(): void {
    const { speed, offset } = this.contact!;
    const share = (v: number, best: number, worst: number) => clamp((worst - v) / (worst - best), 0, 1);
    const rows = [
      { label: 'Closing speed at contact', value: `${(speed * 100).toFixed(0)} cm/s`, points: Math.round(30 * share(speed, 0.1, 0.16)), max: 30 },
      { label: 'Off centre at contact', value: `${(offset * 100).toFixed(0)} cm`, points: Math.round(30 * share(offset, 0.04, 0.16)), max: 30 },
      { label: 'Speed change spent', value: `${this.spent.toFixed(1)} m/s`, points: Math.round(20 * share(this.spent, 6, 20)), max: 20 },
      { label: 'Failed contacts', value: String(this.bounces), points: Math.max(0, 20 - 10 * this.bounces), max: 20 },
    ];
    this.step = 'done';
    this.result = { success: true, score: rows.reduce((s, r) => s + r.points, 0), rows };
  }
  private say(text: string, tone: 'info' | 'bad' = 'info'): void {
    this.log.push({ text, tone });
  }
}
