import { RULES, type Rules } from '../common/rules';
import { clamp, DEG, G0, MOON } from '../artemis2/constants';
import type { Dress, Stage, View } from '../world/stage';
import { flatSpot, easyRate, flyByHand, flyToRing, stopPoint } from '../world/descent';
import { CREW_ROVER } from '../world/rover';
import { Surface, type Goal, type GoalId, type SurfaceState } from '../world/surface';
import { footing, type Ground } from './ground';
import {
  ASCENT_DV, Body, command, deltaV, DOCKED_PROP, fly, LANDER, len, mass, measureTouchdown, ORBIT_ALTITUDE, RETURN_PROP, steerToGate,
  TOUCHDOWN, touchdownLoss, TRANSFER_DV, turnTo, type LanderState, type Touchdown, type Vec,
} from './lander';

export type Assist = 'cadet' | 'engineer';
export type Step = 'undock' | 'transfer' | 'ignition' | 'braking' | 'approach' | 'surface' | 'liftoff' | 'ascent' | 'docking' | 'done';
export type LossCause = 'missed' | 'crash' | 'tipped' | 'stranded' | 'empty';

export interface MoonInput {
  /** Ground directions, -1 to 1: x along the flight path, z to the right of it. */
  x: number;
  z: number;
  /** Engineer: change of descent rate, +1 is up. */
  rise: number;
  /** Walking or driving: 1 is forward. */
  walk: number;
  /** On foot: steps to the right, and the bearing to face. */
  side?: number;
  face?: number | null;
  /** Holds the drill down. */
  drill?: boolean;
}
export const NO_INPUT: MoonInput = { x: 0, z: 0, rise: 0, walk: 0 };

export interface Site {
  ground: Ground;
  elevation: number;
  /** Where the computer first aims: on purpose, a bad spot. */
  aim: [number, number];
  earth: { azimuth: number; elevation: number };
}
/** Order of work on the ground: first on foot, then with the rover. */
export const PLAN: GoalId[] = ['rock', 'earth', 'rover', 'power', 'soil', 'core', 'scan', 'board'];
export interface MoonResult {
  success: boolean;
  cause: LossCause | null;
  score: number;
  rows: Array<{ label: string; value: string; points: number; max: number }>;
}
export interface MoonSnapshot {
  assist: Assist;
  step: Step;
  time: number;
  craft: LanderState;
  target: [number, number];
  rate: number;
  touchdown: Touchdown | null;
  landed: [number, number] | null;
  surface: SurfaceState | null;
}

export const GATE = { p: [-650, 300, 0] as Vec, v: [28, -9, 0] as Vec };
export const BRAKE_TIME = 600;
/** Ignition window, in metres before the landing site. */
export const WINDOW = { ideal: 520_000, late: 486_000 };
/** How far before the mark a push still counts, metres. */
const EARLY = 15_000;
const PERILUNE = 15_000;
const BRAKE_WARP = 12;
const ASCENT_TIME = 380;
const ASCENT_RANGE = 320_000;
/** Orion's waiting orbit, here 3,000 km up with the south pole in view. The real orbit is not yet announced. */
const HIGH_ORBIT = { altitude: 3_000_000, range: -1_000_000 };
export const DOCK_GAP = 40;
/** Point at a given altitude and arc distance from the site, and the horizontal direction there. */
function onArc(body: Body, range: number, altitude: number): { p: Vec; ahead: Vec } {
  const a = range / body.radius;
  const r = body.radius + altitude;
  return { p: [Math.sin(a) * r, Math.cos(a) * r - body.radius, 0], ahead: [Math.cos(a), -Math.sin(a), 0] };
}

export { FLAT } from '../world/descent';

export class MoonMission implements Stage {
  readonly vehicle = LANDER;
  readonly dress: Dress = 'ship';
  step: Step = 'undock';
  time = 0;
  craft: LanderState;
  /** Distance between the docking ports of Orion and the lander. */
  gap = 0;
  target: [number, number];
  /** Commanded vertical speed for the engineer, m/s. */
  rate = -9;
  /** Who lands: the computer flies to the ring, or the player flies the craft. G swaps them. */
  pilot: 'auto' | 'hand' = 'auto';
  touchdown: Touchdown | null = null;
  landed: [number, number] | null = null;
  surface: Surface | null = null;
  warp = 1;
  result: MoonResult | null = null;
  log: Array<{ text: string; tone: 'info' | 'bad' }> = [];
  readonly body: Body;
  private brakeLeft = BRAKE_TIME;
  private ascentLeft = ASCENT_TIME;
  private told = new Set<string>();

  constructor(readonly assist: Assist, readonly site: Site, readonly rules: Rules = RULES.normal) {
    if (assist !== 'cadet') this.pilot = 'hand';
    this.body = new Body(site.ground, site.elevation);
    this.target = [...site.aim];
    this.craft = { t: 0, p: onArc(this.body, HIGH_ORBIT.range, HIGH_ORBIT.altitude).p, v: [0, 0, 0], axis: [0, 1, 0], prop: DOCKED_PROP, throttle: 0 };
  }

  static restore(s: MoonSnapshot, site: Site, rules?: Rules): MoonMission {
    const m = new MoonMission(s.assist, site, rules);
    const c = structuredClone(s);
    Object.assign(m, {
      step: c.step, time: c.time, craft: c.craft, target: c.target, rate: c.rate, touchdown: c.touchdown,
      landed: c.landed,
    });
    if (c.landed && c.surface) m.surface = m.outside(c.landed).restore(c.surface);
    return m;
  }
  snapshot(): MoonSnapshot {
    const { assist, step, time, craft, target, rate, touchdown, landed } = this;
    return structuredClone({ assist, step, time, craft, target, rate, touchdown, landed, surface: this.surface?.snapshot() ?? null });
  }

  // ------------------------------------------------------------ what the scene shows

  get high(): boolean {
    return this.step === 'undock' || this.step === 'transfer' || this.step === 'docking' || (this.step === 'done' && !!this.result?.success);
  }
  get orion(): boolean {
    return this.high;
  }
  get view(): View {
    if (this.high) return 'orbit';
    if (this.result) return 'wreck';
    if (this.step === 'surface') return this.surface!.riding ? 'ride' : 'walk';
    if (this.step === 'approach') return 'land';
    if (this.step === 'liftoff') return 'pad';
    if (this.step === 'ascent') return this.clearance > 45 ? 'climb' : 'pad';
    return 'brake';
  }
  /** Hands the landing to the computer, or takes it back. */
  swapPilot(): void {
    if (this.step !== 'approach') return;
    if (this.pilot === 'auto') {
      this.pilot = 'hand';
      this.rate = Math.max(-14, this.craft.v[1]);
      this.say('You have control.');
      return;
    }
    this.pilot = 'auto';
    const under = this.body.under(this.craft.p);
    this.target = flatSpot(this.body, LANDER, under) ?? under;
    this.say('The computer lands. Move the ring if you like.');
  }
  get guided(): boolean {
    return this.step === 'approach' && this.pilot === 'auto';
  }
  get ring(): [number, number] | null {
    return this.step !== 'approach' ? null : this.guided ? this.target : stopPoint(this.craft, this.body);
  }
  get wreck(): 'crushed' | 'tipped' | null {
    const cause = this.result?.cause;
    return cause === 'crash' || cause === 'empty' ? 'crushed' : cause === 'tipped' ? 'tipped' : null;
  }

  // ------------------------------------------------------------ readouts

  /** Distance still to fly along the surface, metres. */
  get range(): number {
    return -this.body.under(this.craft.p)[0];
  }
  get clearance(): number {
    const [x, z] = this.body.under(this.craft.p);
    return this.body.altitude(this.craft.p) - footing(this.site.ground, x, z, LANDER.legRadius).rest;
  }
  get speed(): number {
    return len(this.craft.v);
  }
  /** Seconds of hovering left before the return propellant is touched. */
  get hoverTime(): number {
    const flow = (mass(this.craft) * this.body.g) / (LANDER.isp * G0);
    return (this.craft.prop - RETURN_PROP) / (flow * this.rules.burn);
  }
  /** Slope under a ring as wide as the landing legs. */
  slopeAt(x: number, z: number): number {
    return footing(this.site.ground, x, z, LANDER.legRadius).slope;
  }
  /** Seconds to the planned start of braking; negative once it has passed. */
  get toIgnition(): number {
    return (this.range - WINDOW.ideal) / Math.max(1, this.speed);
  }
  get goal(): Goal | null {
    return this.surface?.goal ?? null;
  }

  // ------------------------------------------------------------ orders

  /** The main action of the current step. Returns true when something happened. */
  action(): boolean {
    switch (this.step) {
      case 'undock':
        this.step = 'transfer';
        this.say('Undocked. Two crew stay aboard Orion.');
        return true;
      case 'transfer':
        this.enterDescentOrbit();
        return true;
      case 'ignition':
        if (this.range > WINDOW.ideal + EARLY) {
          this.say('Too early. Wait for the mark.');
          return false;
        }
        this.ignite();
        return true;
      case 'approach': {
        const spot = this.pilot === 'auto' ? this.findFlat() : null;
        if (!spot) return false;
        this.target = spot;
        this.say('Houston marked a flat spot.');
        return true;
      }
      case 'surface':
        if (!this.surface!.act()) return false;
        if (!this.goal) this.step = 'liftoff';
        return true;
      case 'liftoff':
        this.step = 'ascent';
        this.warp = 1;
        this.craft.throttle = 1;
        this.say('Liftoff from the Moon.');
        return true;
      default:
        return false;
    }
  }

  /** Speed at the low point of an ellipse that rises to the 100 km orbit. */
  private get lowSpeed(): number {
    const r = this.body.radius + PERILUNE;
    return Math.sqrt(MOON.mu * (2 / r - 2 / (r + this.body.radius + ORBIT_ALTITUDE)));
  }
  private enterDescentOrbit(): void {
    const { p, ahead } = onArc(this.body, -(WINDOW.ideal + 20_000), PERILUNE);
    const v = this.lowSpeed;
    this.craft = { ...this.craft, p, v: [ahead[0] * v, ahead[1] * v, 0], axis: [-ahead[0], -ahead[1], 0], prop: LANDER.prop, throttle: 0 };
    this.step = 'ignition';
    this.time += 12 * 3600;
    this.say('15 km above the Moon, 1.7 km/s.');
  }
  private ignite(): void {
    this.step = 'braking';
    this.brakeLeft = BRAKE_TIME;
    this.warp = BRAKE_WARP;
    this.say('Engines at work. The computer steers the braking.');
  }

  /** Nearest flat, roomy place around the ring. */
  findFlat(): [number, number] | null {
    return flatSpot(this.body, LANDER, this.target);
  }

  // ------------------------------------------------------------ clock

  advance(dt: number, input: MoonInput = NO_INPUT): void {
    let left = dt * this.warp;
    while (left > 1e-9 && !this.result) {
      const h = Math.min(left, this.step === 'surface' || this.step === 'approach' ? 0.02 : 0.1);
      this.tick(h, input);
      this.time += h;
      left -= h;
    }
  }

  private tick(h: number, input: MoonInput): void {
    const c = this.craft;
    switch (this.step) {
      case 'transfer':
        this.gap += Math.min(2.2, 0.3 + this.gap * 0.15) * h;
        break;
      case 'ignition':
        turnTo(c, [-c.v[0], -c.v[1], 0], h);
        fly(c, this.body, h);
        if (this.assist === 'cadet' ? this.range < WINDOW.ideal : this.range < WINDOW.late) {
          if (this.assist === 'cadet') this.ignite();
          else this.lose('missed');
        }
        break;
      case 'braking': {
        command(c, this.body, steerToGate(c, GATE, this.brakeLeft), h);
        fly(c, this.body, h);
        this.brakeLeft -= h;
        this.milestone('half', this.speed < 850, 'Half the speed is gone.');
        this.milestone('low', this.range < 40_000, '40 km to go. Mons Mouton is ahead.');
        if (this.brakeLeft < 25 && this.brakeLeft + h >= 25) this.warp = Math.min(this.warp, 4);
        if (this.brakeLeft <= 0) {
          this.step = 'approach';
          this.warp = 1;
          this.rate = -9;
          this.say(this.assist === 'cadet' ? 'The computer aims at a crater wall. Move the ring.' : 'You have control. {G} gives it to the computer.');
        }
        break;
      }
      case 'approach':
        this.approach(h, input);
        break;
      case 'surface':
        this.surface!.step(h, input.walk, input.z, input.drill, input.side, input.face);
        break;
      case 'ascent': {
        const end = onArc(this.body, ASCENT_RANGE, PERILUNE);
        const v = this.lowSpeed;
        const done = ASCENT_TIME - this.ascentLeft;
        if (done < 8) {
          turnTo(c, [0, 1, 0], h);
          c.throttle = 1;
        } else {
          command(c, this.body, steerToGate(c, { p: end.p, v: [end.ahead[0] * v, end.ahead[1] * v, 0] }, this.ascentLeft), h);
          if (done > 14 && done - h <= 14 && this.warp === 1) this.warp = BRAKE_WARP;
        }
        fly(c, this.body, h);
        this.ascentLeft -= h;
        if (c.prop === 0) this.lose('stranded');
        else if (this.ascentLeft <= 0) this.meetOrion();
        break;
      }
      case 'docking':
        this.gap = Math.max(0, this.gap - clamp(this.gap * 0.28, 0.7, 6) * h);
        if (this.gap === 0) this.win();
        break;
      default:
    }
  }

  private approach(h: number, input: MoonInput): void {
    const c = this.craft;
    const before = c.prop;
    if (this.pilot === 'auto') flyToRing(c, this.body, LANDER, this.target, input, h);
    else {
      this.rate = this.assist === 'cadet' ? easyRate(this.clearance, input.rise, null) : clamp(this.rate + input.rise * 3 * h, -14, 4);
      flyByHand(c, this.body, LANDER, this.rate, input, h);
    }
    c.prop = Math.max(0, before - (before - c.prop) * this.rules.burn);
    this.milestone('fuel', this.hoverTime < 45, '45 seconds of fuel before the return reserve.', 'bad');
    this.milestone('reserve', this.hoverTime < 0, 'You are burning the fuel for the trip home.', 'bad');
    this.milestone('dust', this.clearance < 30, 'Picking up dust.');
    if (this.clearance <= 0) this.contact();
  }

  private contact(): void {
    const c = this.craft;
    const t = measureTouchdown(c, this.body);
    const [x, z] = this.body.under(c.p);
    this.touchdown = t;
    this.landed = [x, z];
    const dry = c.prop === 0;
    c.throttle = 0;
    c.v = [0, 0, 0];
    c.p[1] -= this.clearance;
    const loss = touchdownLoss(t, this.rules);
    if (loss) this.lose(loss === 'crash' && dry ? 'empty' : loss);
    else if (deltaV(c) < ASCENT_DV + TRANSFER_DV) this.lose('stranded');
    else {
      c.axis = [0, 1, 0];
      this.step = 'surface';
      this.surface = this.outside([x, z]);
      this.say('Contact. Engines stopped. You are on the Moon.');
    }
  }

  // ------------------------------------------------------------ surface

  private outside(landed: [number, number]): Surface {
    const { ground, earth } = this.site;
    return new Surface({ ground, earth, g: this.body.g, radius: this.body.radius }, landed, CREW_ROVER, LANDER.legRadius, PLAN, this.assist === 'cadet', (text) => this.say(text));
  }

  private meetOrion(): void {
    if (deltaV(this.craft) < TRANSFER_DV) {
      this.lose('stranded');
      return;
    }
    const c = this.craft;
    c.prop = mass(c) / Math.exp(TRANSFER_DV / (LANDER.isp * G0)) - LANDER.dry;
    c.p = onArc(this.body, HIGH_ORBIT.range, HIGH_ORBIT.altitude).p;
    c.v = [0, 0, 0];
    c.axis = [0, 1, 0];
    c.throttle = 0;
    this.gap = DOCK_GAP;
    this.step = 'docking';
    this.warp = 1;
    this.time += 12 * 3600;
    this.say('Orion ahead. The computers line up the ports.');
  }

  // ------------------------------------------------------------ ending

  private say(text: string, tone: 'info' | 'bad' = 'info'): void {
    this.log.push({ text, tone });
  }
  private milestone(id: string, when: boolean, text: string, tone: 'info' | 'bad' = 'info'): void {
    if (!when || this.told.has(id)) return;
    this.told.add(id);
    this.say(text, tone);
  }
  private lose(cause: LossCause): void {
    this.step = 'done';
    this.warp = 1;
    this.craft.throttle = 0;
    this.result = { success: false, cause, score: 0, rows: [] };
  }
  private win(): void {
    const t = this.touchdown!;
    const spare = deltaV(this.craft);
    const share = (v: number, best: number, worst: number) => clamp((worst - v) / (worst - best), 0, 1);
    const { core, choice } = this.surface!;
    const rows = [
      { label: 'Touchdown speed', value: `${t.vertical.toFixed(1)} m/s`, points: Math.round(20 * share(t.vertical, 1.3, TOUCHDOWN.vertical)), max: 20 },
      { label: 'Sideways drift', value: `${t.horizontal.toFixed(1)} m/s`, points: Math.round(10 * share(t.horizontal, 0.3, TOUCHDOWN.horizontal)), max: 10 },
      { label: 'Slope under the legs', value: `${t.slope.toFixed(1)}°`, points: Math.round(20 * share(t.slope, 4, TOUCHDOWN.slope)), max: 20 },
      { label: 'Ice kept frozen in the core', value: `${Math.round(core * 100)}%`, points: Math.round(20 * core), max: 20 },
      { label: 'Solar flare', value: ['Behind soil and tanks', 'Under a suit', 'In the open'][choice ?? 2], points: [15, 5, 0][choice ?? 2], max: 15 },
      { label: 'Spare Δv at Orion', value: `${Math.round(spare)} m/s`, points: Math.round(15 * clamp(spare / 250, 0, 1)), max: 15 },
    ];
    this.step = 'done';
    this.result = { success: true, cause: null, score: rows.reduce((s, r) => s + r.points, 0), rows };
  }
}
