/**
 * Landings away from the Artemis route: Perseverance on Mars, and free flight to any solid world.
 * Both use the same flight equations as the Moon landing, with the mass and air of the world below.
 */
import { clamp, DEG } from '../artemis2/constants';
import type { Ground } from '../lunar/ground';
import { RULES, type Rules } from '../common/rules';
import { Body, command, dot, fly, len, measureTouchdown, steerToGate, TOUCHDOWN, touchdownLoss, turnTo, unit, type LanderState, type Touchdown, type Vec, type Vehicle } from '../lunar/lander';
import type { Assist, MoonInput, MoonResult } from '../lunar/mission';
import { NO_INPUT } from '../lunar/mission';
import { clearanceOf, FLAT, flatSpot, easyRate, flyByHand, flyToRing, sidePush, stopPoint } from './descent';
import { RELICS, type Relic, type RelicId } from './relics';
import { CREW_ROVER, PERSEVERANCE, STRIDER } from './rover';
import type { Dress, Stage, View } from './stage';
import { Surface, type GoalId, type SurfaceState } from './surface';
import { gravityOf, WORLDS, type WorldId } from './worlds';

export type Kind = 'mars' | 'free';
export type ExStep = 'orbit' | 'entry' | 'chute' | 'braking' | 'approach' | 'surface' | 'aboard' | 'climb' | 'done';
export type ExLoss = 'crash' | 'tipped' | 'empty' | 'torn' | 'relic';
export interface ExSite {
  ground: Ground;
  elevation: number;
  world: WorldId;
  /** An Apollo lander stands here. */
  relic?: RelicId;
}
/** Free distance the ship keeps from an old lander, m. */
const APART = 60;
/** Closer than this, a landing beside an old lander is not safe, m. */
const CROWDED = 25;
export interface ExSnapshot {
  kind: Kind;
  assist: Assist;
  step: ExStep;
  time: number;
  craft: LanderState;
  target: [number, number];
  cruise: number | null;
  rate: number;
  brakeLeft: number;
  touchdown: Touchdown | null;
  landed: [number, number] | null;
  surface: SurfaceState | null;
}

/** Rocket stage of about 670 kg empty carrying the 1,025 kg rover, with eight engines of about 3 kN. Rounded. */
export const SKY_CRANE: Vehicle = { dry: 1_700, thrust: 8 * 3_100, isp: 220, minThrottle: 0.12, prop: 400, legRadius: 1.5, height: 4, slew: 40 * DEG, drag: 6 };
export const CAPSULE = { mass: 3_300, area: 27, lift: 0.24, chute: 218, light: 2_850 };
const ENTRY = { altitude: 125_000, speed: 5_400, angle: 15.5 * DEG };
export const POWERED = 2_100;
export const MARS_PLAN: GoalId[] = ['floor', 'dunes', 'clay', 'cache'];

/**
 * Free flight uses an invented craft: the Moon lander with engines sized to each world's gravity
 * and tanks that never run dry. Everything it flies through is real.
 */
export function explorerFor(id: WorldId): Vehicle {
  const g = gravityOf(WORLDS[id]);
  return { dry: 16_000, thrust: 28_000 * (g + Math.max(1.4 * g, 2)), isp: 455, minThrottle: Math.min(0.12, g / 12), prop: 12_000, legRadius: 5.2, height: 15.6, slew: 20 * DEG, drag: 40 };
}
const BRAKE = 54;
/** Mars: the rockets hand over this high above the ground and this far short of the target. */
const GATE = { over: 90, back: 80, sink: 12 };

export class Expedition implements Stage {
  step: ExStep = 'orbit';
  time = 0;
  craft: LanderState;
  target: [number, number] = [0, 0];
  /** Height above ground held in free flight; null while landing. */
  cruise: number | null = null;
  rate = -9;
  /** Who lands: the computer flies to the ring, or the player flies the craft. G swaps them. */
  pilot: 'auto' | 'hand' = 'auto';
  brakeLeft = 0;
  touchdown: Touchdown | null = null;
  landed: [number, number] | null = null;
  surface: Surface | null = null;
  warp = 1;
  result: MoonResult | null = null;
  loss: ExLoss | null = null;
  log: Array<{ text: string; tone: 'info' | 'bad' }> = [];
  readonly body: Body;
  readonly vehicle: Vehicle;
  /** What the player has found so far, as keys of the notebook. */
  readonly found: string[] = [];
  readonly relic: Relic | null = null;
  readonly gap = 0;
  readonly orion = false;
  maxG = 0;
  /** Where braking ends in free flight: speed ahead and distance short of the target. */
  private readonly gate: { v: number; back: number };
  private told = new Set<string>();

  constructor(readonly kind: Kind, readonly assist: Assist, readonly site: ExSite, readonly rules: Rules = RULES.normal) {
    if (assist !== 'cadet') this.pilot = 'hand';
    const world = WORLDS[site.world];
    this.body = new Body(site.ground, site.elevation, world);
    const pace = Math.min(26, Math.sqrt(1.4 * sidePush(this.body) * 420));
    this.gate = this.thick ? { v: 7, back: 110 } : { v: pace, back: pace * 16 };
    this.vehicle = kind === 'mars' ? SKY_CRANE : explorerFor(site.world);
    if (site.relic) {
      const [x, z] = flatSpot(this.body, this.vehicle, [0, 0], 700) ?? [0, 0];
      this.relic = { id: site.relic, x, z, done: false };
    }
    const spot = this.flat(this.relic ? [this.relic.x, this.relic.z] : [0, 0], 700);
    // The Mars computer compares the ground with its map and starts from a rough spot, as on the Moon.
    this.target = kind === 'free' ? spot ?? (this.relic ? [this.relic.x + APART, this.relic.z] : [0, 0]) : [0, 0];
    this.craft = { t: 0, p: this.arc(-0.35 * world.radius, 0.9 * world.radius).p, v: [0, 0, 0], axis: [0, 1, 0], prop: this.vehicle.prop, throttle: 0 };
  }
  static restore(s: ExSnapshot, site: ExSite, rules?: Rules): Expedition {
    const m = new Expedition(s.kind, s.assist, site, rules);
    const { surface, kind: _k, assist: _a, ...rest } = structuredClone(s);
    Object.assign(m, rest);
    if (m.landed && surface) m.surface = m.outside(m.landed).restore(surface);
    return m;
  }
  snapshot(): ExSnapshot {
    const { kind, assist, step, time, craft, target, cruise, rate, brakeLeft, touchdown, landed } = this;
    return structuredClone({ kind, assist, step, time, craft, target, cruise, rate, brakeLeft, touchdown, landed, surface: this.surface?.snapshot() ?? null });
  }

  // ------------------------------------------------------------ what the scene shows

  get high(): boolean {
    return this.step === 'orbit';
  }
  get view(): View {
    if (this.high) return 'orbit';
    if (this.result) return this.result.success ? 'ride' : 'wreck';
    if (this.step === 'surface') return this.surface!.riding ? 'ride' : 'walk';
    if (this.step === 'approach') return this.landed ? 'pad' : 'land';
    if (this.step === 'aboard') return 'pad';
    return this.step === 'climb' ? 'climb' : 'brake';
  }
  get dress(): Dress {
    if (this.kind === 'free') return 'ship';
    return this.step === 'entry' || this.step === 'orbit' ? 'capsule' : this.step === 'chute' ? 'chute' : 'crane';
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
    this.target = this.flat(under) ?? under;
    this.say('The computer lands. Move the ring if you like.');
  }
  get guided(): boolean {
    return this.step === 'approach' && this.pilot === 'auto';
  }
  get ring(): [number, number] | null {
    return this.step !== 'approach' ? null : this.guided ? this.target : stopPoint(this.craft, this.body);
  }
  get wreck(): 'crushed' | 'tipped' | null {
    return this.loss === null ? null : this.loss === 'tipped' || this.loss === 'relic' ? 'tipped' : 'crushed';
  }

  // ------------------------------------------------------------ readouts

  get clearance(): number {
    return clearanceOf(this.craft, this.body, this.vehicle);
  }
  get speed(): number {
    return len(this.craft.v);
  }
  get mach(): number {
    return this.body.world.air ? this.speed / this.body.world.air.sound : 0;
  }
  get range(): number {
    return -this.body.under(this.craft.p)[0];
  }
  /** Air so dense that it brakes the craft by itself. */
  get thick(): boolean {
    return (this.body.world.air?.density ?? 0) > 5;
  }
  /** Seconds of hovering left. */
  get hoverTime(): number {
    if (this.kind === 'free') return Infinity;
    return (this.craft.prop * this.vehicle.isp * 9.80665) / ((this.vehicle.dry + this.craft.prop) * this.body.g * this.rules.burn);
  }
  /** An old lander stands too close to this point to land on it. */
  crowded(x: number, z: number): boolean {
    return !!this.relic && Math.hypot(x - this.relic.x, z - this.relic.z) < CROWDED;
  }
  slopeAt(x: number, z: number): number {
    return measureTouchdown({ ...this.craft, p: [x, 0, z] }, this.body, this.vehicle).slope;
  }
  /** Astronaut stands close enough to climb aboard. */
  get atShip(): boolean {
    const s = this.surface;
    return !!s && s.keep > 0 && !s.riding && s.distance(...s.landed) < s.keep + 3;
  }

  // ------------------------------------------------------------ orders

  /** The nearest flat ground that keeps clear of an old lander. */
  private flat(from: [number, number], reach = 320): [number, number] | null {
    const { relic } = this;
    const near = flatSpot(this.body, this.vehicle, from, reach);
    const off = (p: [number, number]) => (relic ? Math.hypot(p[0] - relic.x, p[1] - relic.z) : Infinity);
    if (!near || !relic || off(near) >= APART) return near;
    const side = Math.atan2(from[1] - relic.z, from[0] - relic.x);
    let best: [number, number] | null = null;
    for (let i = 0; i < 12; i++) {
      const a = side + (i / 12) * 2 * Math.PI;
      const spot = flatSpot(this.body, this.vehicle, [relic.x + Math.cos(a) * (APART + 5), relic.z + Math.sin(a) * (APART + 5)], reach);
      if (spot && off(spot) >= APART && (!best || off(spot) < off(best))) best = spot;
    }
    return best;
  }
  private arc(range: number, altitude: number): { p: Vec; ahead: Vec } {
    const a = range / this.body.radius;
    const r = this.body.radius + altitude;
    return { p: [Math.sin(a) * r, Math.cos(a) * r - this.body.radius, 0], ahead: [Math.cos(a), -Math.sin(a), 0] };
  }
  /** The main action of the current step. */
  action(): boolean {
    switch (this.step) {
      case 'orbit':
        if (this.kind === 'mars') this.enter();
        else this.brake();
        return true;
      case 'entry':
        return this.openChute();
      case 'chute':
        if (this.clearance > POWERED + 400) return false;
        this.lightUp();
        return true;
      case 'approach': {
        const spot = this.pilot === 'auto' || this.cruise !== null ? this.flat(this.pilot === 'auto' ? this.target : this.body.under(this.craft.p), 500) : null;
        if (this.cruise !== null) {
          this.cruise = null;
          this.rate = -4;
          this.say('Going down.');
        } else if (!spot) return false;
        else this.say('Found a flat spot.');
        if (spot) this.target = spot;
        return true;
      }
      case 'surface': {
        const s = this.surface!;
        if (this.kind === 'free') return this.explore(s);
        if (!s.act()) return false;
        if (!s.goal) this.win();
        return true;
      }
      case 'aboard':
        this.takeOff();
        return true;
      default:
        return false;
    }
  }
  /** Free flight on the ground: whatever is at hand. */
  private explore(s: Surface): boolean {
    if (s.busy) return false;
    if (s.rover.tipped) return s.act();
    if (s.atFind) {
      const { find } = s.nearest!;
      s.sample(() => {
        find.done = true;
        const left = s.finds.filter((f) => !f.done).length;
        const i = s.finds.length - left - 1;
        this.found.push(`${this.site.world}.${i}`);
        this.say(`${FINDS[this.site.world][i]} ${left ? `${left} more to find.` : 'That was the last one here.'}`);
      });
      return true;
    }
    if (s.atRelic) {
      const { id } = s.relic!;
      s.relic!.done = true;
      this.found.push(id);
      this.say(RELICS[id].text);
      return true;
    }
    if (s.remote) return s.swap();
    if (!s.manned) {
      this.step = 'aboard';
      this.say('The robot waits outside.');
      return true;
    }
    if (s.riding || s.nearRover) return s.mount();
    if (this.atShip) {
      this.step = 'aboard';
      this.say('Hatch closed.');
      return true;
    }
    s.sample(() => {
      s.samples++;
      this.say(NOTES[this.site.world][(s.samples - 1) % NOTES[this.site.world].length]);
    });
    return true;
  }
  /** Stands on the ground at the middle of the site, for the title picture. */
  parked(): void {
    this.landed = [0, 0];
    this.surface = this.outside(this.landed);
    this.step = 'surface';
  }
  /** Leaves the ship again without taking off. */
  goOutside(): boolean {
    if (this.step !== 'aboard' || !this.surface) return false;
    this.step = 'surface';
    return true;
  }
  leave(): void {
    if (this.kind !== 'free' || (this.step !== 'aboard' && this.step !== 'approach')) return;
    this.landed = null;
    this.surface = null;
    this.step = 'climb';
    this.brakeLeft = 14;
    this.say(`Leaving ${this.body.world.name}.`);
  }
  private takeOff(): void {
    this.target = [...this.body.under(this.craft.p)];
    this.step = 'approach';
    this.cruise = 80;
    this.rate = 4;
    this.landed = null;
    this.surface = null;
    this.touchdown = null;
    this.craft.p[1] += 0.3;
    this.say('Airborne. {W} {A} {S} {D} flies you anywhere from here.');
  }

  /** Starts so that the parachute ends its work just short of the site: the same flight is flown ahead of time. */
  private enter(): void {
    const start = (range: number): void => {
      const { p, ahead } = this.arc(range, ENTRY.altitude);
      const up = this.body.up(p);
      const [c, s] = [Math.cos(ENTRY.angle) * ENTRY.speed, Math.sin(ENTRY.angle) * ENTRY.speed];
      const v = [0, 1, 2].map((i) => ahead[i] * c - up[i] * s) as Vec;
      this.craft = { t: 0, p, v, axis: unit([-v[0], -v[1], -v[2]]), prop: this.vehicle.prop, throttle: 0 };
      this.step = 'entry';
      this.maxG = 0;
    };
    start(-700_000);
    const quiet = this.log.length;
    for (let i = 0; i < 9000 && (this.step as ExStep) !== 'braking'; i++) this.tick(0.1, NO_INPUT, true);
    const overshoot = -this.range + 350;
    this.log.length = quiet;
    this.told.clear();
    this.time = 0;
    start(-700_000 - overshoot);
    this.warp = 8;
    this.say('Top of the air, 5.4 km/s. The heat shield does the braking.');
  }
  private openChute(): boolean {
    if (this.mach > this.rules.mach + 0.6) {
      this.say('Far too fast. The parachute would be torn off.', 'bad');
      return false;
    }
    if (this.mach > this.rules.mach) {
      this.lose('torn');
      return true;
    }
    this.step = 'chute';
    this.warp = 4;
    this.say('Parachute open, 21.5 metres across.');
    return true;
  }
  private lightUp(): void {
    this.step = 'braking';
    this.brakeLeft = (2 * (this.clearance - GATE.over)) / (GATE.sink - this.craft.v[1]);
    this.warp = 2;
    this.craft.axis = unit([-this.craft.v[0] * 0.3, 1, -this.craft.v[2] * 0.3]);
    this.say('Rockets lit. The cameras compare the ground with the map.');
  }
  private brake(): void {
    const g = this.body.g;
    const { v: end, back } = this.gate;
    const time = this.thick ? 45 : BRAKE;
    const v = this.thick ? 7 : end + 0.75 * Math.min(g, 4) * time;
    const sink = this.thick ? 9 : 22;
    const [x, z] = [this.target[0] - back - ((v + end) / 2) * time, this.target[1]];
    const height = this.site.ground.height(this.target[0] - back, z) + 300 + ((sink + 9) / 2) * time;
    this.craft = { t: 0, p: [x, height, z], v: [v, -sink, 0], axis: unit([this.thick ? -0.1 : -0.7, 0.7, 0]), prop: this.vehicle.prop, throttle: 0.5 };
    this.step = 'braking';
    this.brakeLeft = time;
    this.warp = 3;
    this.say(this.thick ? 'The air is as thick as deep water and has already stopped you.' : `Engines on. ${this.body.world.name} pulls ${(g / 9.80665).toFixed(2)} times as hard as Earth.`);
  }

  // ------------------------------------------------------------ clock

  advance(dt: number, input: MoonInput = NO_INPUT): void {
    let left = dt * this.warp;
    while (left > 1e-9 && !this.result) {
      const h = Math.min(left, 0.02 * (this.step === 'entry' ? 2 : 1));
      this.tick(h, input, false);
      this.time += h * (this.step === 'surface' && this.surface!.riding ? this.surface!.spec.lapse : 1);
      left -= h;
    }
  }
  private tick(h: number, input: MoonInput, rehearsal: boolean): void {
    const c = this.craft;
    const cadet = this.assist === 'cadet' || rehearsal;
    switch (this.step) {
      case 'entry': {
        const before = this.mach;
        this.fall(h, CAPSULE.area, CAPSULE.mass, CAPSULE.lift);
        this.milestone('heat', this.speed < 4_800, 'Peak heating. The gas in front of the shield glows at over 2,000 °C.');
        this.milestone('slow', this.speed < 1_500, 'Most of the speed is gone, all of it to friction.');
        if (before >= 3 && this.mach < 3 && this.warp > 2 && !rehearsal) this.warp = 2;
        if (cadet && this.mach < 1.75) this.openChute();
        else if (this.clearance <= 0) this.lose('crash');
        break;
      }
      case 'chute': {
        const before = this.clearance;
        this.fall(h, CAPSULE.chute, CAPSULE.light, 0);
        this.milestone('shield', this.speed < 150, 'Heat shield dropped. Radar sees the ground.');
        if (before >= 2_900 && this.clearance < 2_900 && this.warp > 1 && !rehearsal) this.warp = 2;
        if (cadet && this.clearance < POWERED) this.lightUp();
        else if (this.clearance <= 0) this.lose('crash');
        break;
      }
      case 'braking': {
        const mars = this.kind === 'mars';
        const over = mars ? GATE.over : 300;
        const back = mars ? GATE.back : this.gate.back;
        const [tx, tz] = this.target;
        const high = this.site.ground.height(tx - back, tz) + over;
        command(c, this.body, steerToGate(c, { p: [tx - back, high, tz], v: [mars ? 8 : this.gate.v, mars ? -GATE.sink : -9, 0] }, this.brakeLeft), h, this.vehicle);
        fly(c, this.body, h, this.vehicle);
        this.brakeLeft -= h;
        if (this.clearance <= 0) this.lose('crash');
        else if (this.brakeLeft <= 0) {
          this.step = 'approach';
          this.warp = 1;
          this.rate = -9;
          this.say(this.assist === 'cadet' ? 'Move the ring, or let the computer land.' : 'You have control. {G} gives it to the computer.');
        }
        break;
      }
      case 'approach':
        this.approach(h, input);
        break;
      case 'surface': {
        const s = this.surface!;
        s.step(h, input.walk, input.z, input.drill, input.side, input.face);
        break;
      }
      case 'climb': {
        const up = this.body.up(c.p);
        turnTo(c, [up[0] + 0.4 * (14 - this.brakeLeft) / 14, up[1], up[2]], h, this.vehicle);
        c.throttle = 1;
        fly(c, this.body, h, this.vehicle);
        c.prop = this.vehicle.prop;
        this.brakeLeft -= h;
        if (this.brakeLeft <= 0) {
          this.step = 'done';
          this.result = { success: true, cause: null, score: 0, rows: [] };
        }
        break;
      }
      default:
    }
  }
  /** Falling through air behind a shield or under a parachute. */
  private fall(h: number, area: number, m: number, lift: number): void {
    const c = this.craft;
    const v = Math.max(1, this.speed);
    const drag = (0.5 * this.body.density(c.p) * area * v * v) / m;
    this.maxG = Math.max(this.maxG, drag / 9.80665);
    const g = this.body.gravity(c.p);
    const up = this.body.up(c.p);
    const along = unit(c.v);
    const k = dot(up, along);
    const side = unit([up[0] - along[0] * k, up[1] - along[1] * k, up[2] - along[2] * k]);
    const slow = Math.min(drag, (0.5 * v) / h);
    for (let i = 0; i < 3; i++) {
      c.v[i] += (g[i] - along[i] * slow + side[i] * drag * lift) * h;
      c.p[i] += c.v[i] * h;
    }
    c.axis = unit([-c.v[0], -c.v[1], -c.v[2]]);
    c.t += h;
  }
  private approach(h: number, input: MoonInput): void {
    const c = this.craft;
    const before = c.prop;
    if (this.cruise !== null) this.cruise = clamp(this.cruise * Math.exp(input.rise * 0.7 * h), 30, 3_000);
    if (this.pilot === 'auto') flyToRing(c, this.body, this.vehicle, this.target, input, h, this.cruise);
    else {
      this.rate = this.assist === 'cadet' ? easyRate(this.clearance, input.rise, this.cruise) : clamp(this.rate + input.rise * 3 * h, -14, 8);
      flyByHand(c, this.body, this.vehicle, this.rate, input, h);
    }
    c.prop = this.kind === 'free' ? this.vehicle.prop : Math.max(0, before - (before - c.prop) * this.rules.burn);
    this.milestone('fuel', this.hoverTime < 20, '20 seconds of fuel left.', 'bad');
    if (this.clearance <= 0) this.contact();
  }
  private contact(): void {
    const c = this.craft;
    if (this.cruise !== null && c.v[1] >= -0.5) return;
    const t = measureTouchdown(c, this.body, this.vehicle);
    const [x, z] = this.body.under(c.p);
    this.touchdown = t;
    this.landed = [x, z];
    this.cruise = null;
    const dry = c.prop === 0;
    c.throttle = 0;
    c.v = [0, 0, 0];
    c.p[1] -= this.clearance;
    if (this.relic && Math.hypot(x - this.relic.x, z - this.relic.z) < this.vehicle.legRadius + 6) return this.lose('relic');
    const loss = touchdownLoss(t, this.rules);
    if (loss) return this.lose(loss === 'crash' && dry ? 'empty' : loss);
    c.axis = [0, 1, 0];
    this.surface = this.outside([x, z]);
    if (this.site.world === 'venus') {
      this.step = 'aboard';
      this.say('Down on Venus. Nobody steps out: 460 °C and the pressure of 900 m of sea.');
    } else {
      this.step = 'surface';
      this.say(this.kind === 'mars' ? 'Tango delta. Perseverance is on Mars.' : `Contact. You are on ${this.site.world === 'moon' ? 'the Moon' : this.body.world.name}.`);
    }
  }
  private outside(landed: [number, number]): Surface {
    const mars = this.kind === 'mars';
    const place = { ground: this.site.ground, g: this.body.g, radius: this.body.radius, earth: null };
    // On Venus only the robot goes out.
    const alone = this.site.world === 'venus';
    const s = new Surface(place, landed, mars ? PERSEVERANCE : alone ? STRIDER : CREW_ROVER, mars ? 0 : this.vehicle.legRadius, mars ? MARS_PLAN : [], this.assist === 'cadet', (text) => this.say(text), mars || alone ? null : STRIDER, this.relic);
    if (!mars) s.scatter();
    return s;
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
  private lose(cause: ExLoss): void {
    this.loss = cause;
    this.step = 'done';
    this.warp = 1;
    this.craft.throttle = 0;
    this.landed ??= this.body.under(this.craft.p);
    this.result = { success: false, cause: null, score: 0, rows: [] };
  }
  private win(): void {
    const t = this.touchdown!;
    const { core, choice, rover } = this.surface!;
    const share = (v: number, best: number, worst: number) => clamp((worst - v) / (worst - best), 0, 1);
    const off = Math.hypot(...this.landed!);
    const rows = [
      { label: 'Touchdown speed', value: `${t.vertical.toFixed(1)} m/s`, points: Math.round(20 * share(t.vertical, 1.3, TOUCHDOWN.vertical)), max: 20 },
      { label: 'Slope under the wheels', value: `${t.slope.toFixed(1)}°`, points: Math.round(20 * share(t.slope, 5, TOUCHDOWN.slope)), max: 20 },
      { label: 'Distance from the target', value: `${Math.round(off)} m`, points: Math.round(20 * share(off, 200, 900)), max: 20 },
      { label: 'Core kept cool', value: `${Math.round(core * 100)}%`, points: Math.round(20 * core), max: 20 },
      { label: 'Dust storm', value: ['Parked and measured it', 'Drove half blind', 'Switched the heaters off'][choice ?? 2], points: [20, 8, 0][choice ?? 2], max: 20 },
    ];
    this.say(`${Math.round(rover.odometer)} m driven.`);
    this.step = 'done';
    this.result = { success: true, cause: null, score: rows.reduce((s, r) => s + r.points, 0), rows };
  }
}
export { FLAT };

/** What the scanner leads to, in the order it is found. */
export const FINDS: Record<WorldId, [string, string, string]> = {
  moon: ['Orange glass: droplets from a fire fountain billions of years ago.', 'Bright rock from the old crust, once afloat on an ocean of magma.', 'A splash of melted rock from a distant impact.'],
  mars: ['A meteorite of iron and nickel. Rovers have found several here.', 'Pale veins of gypsum: water once ran through this crack.', 'Small round pebbles of hematite. They grow in wet ground.'],
  mercury: ['Rock rich in sulphur. Mercury has far more of it than Earth.', 'Glass from an impact at tens of kilometres per second.', 'A hollow in the making: something here turns to gas in the heat.'],
  venus: ['Basalt, close to what the floor of Earth’s oceans is made of.', 'Thin plates of rock, like those in the pictures of Venera 13.', 'A crust that the hot air has slowly eaten into.'],
  ceres: ['Washing soda, left where salty water reached the surface.', 'Clay with ammonia in it. It may have formed far from the Sun.', 'A patch of ice. Without air it slowly turns to vapour.'],
  pluto: ['Frozen nitrogen. It flows like a glacier here.', 'Red tholin dust, made by sunlight out of methane.', 'A block of water ice, hard as granite, that floats in nitrogen ice.'],
};
/** What a sample tells you, one line at a time. */
const NOTES: Record<WorldId, string[]> = {
  moon: ['Glass beads in the dust: tiny meteorites melt the soil as they hit.', 'No water, no air, no weathering. This rock looks as it did billions of years ago.', 'The dust is sharp. Nothing here ever rounds a grain.'],
  mars: ['The red is rust: iron oxide, only a thin coat over dark rock.', 'The air is 95% carbon dioxide and thinner than on top of Everest.', 'The soil holds perchlorate salts. Plants would need it washed first.'],
  mercury: ['Hot enough by day to melt lead, and −180 °C at night.', 'The ground is dark with carbon, perhaps from a first crust of graphite.', 'One day here, sunrise to sunrise, lasts two Mercury years.'],
  venus: ['Flat dark lava, much like the slabs Venera 13 photographed in 1982.'],
  ceres: ['Clay and salt with ice below: a quarter of Ceres may be water.', 'You weigh about 3% of what you weigh at home.', 'The bright spots of Occator are salt, left by brine from below.'],
  pluto: ['Water ice here is as hard as granite. It is about −230 °C.', 'The red stain is tholin: sunlight cooks methane into tar.', 'The Sun is about 1,500 times fainter than at home, and still brighter than a full Moon.'],
};
