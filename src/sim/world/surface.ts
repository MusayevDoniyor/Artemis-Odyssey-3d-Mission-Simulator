/** Life on the ground: walking, driving, the places to visit, drilling and storms. Shared by every world. */
import type { Relic } from './relics';
import { clamp, DEG } from '../artemis2/constants';
import { footing, type Ground } from '../lunar/ground';
import { coreQuality, MARS_LAYERS, MOON_LAYERS, startDrill, stepDrill, type Drill, type Layer } from './drill';
import { Nav, type Field } from './nav';
import { drive, parkRover, rightRover, STANCES, type Rover, type RoverSpec } from './rover';

export interface Astronaut {
  x: number;
  z: number;
  /** Height of the boots above the ground. */
  hop: number;
  vy: number;
  vx: number;
  vz: number;
  /** Heading in radians: 0 is downrange, positive turns right. */
  yaw: number;
  pitch: number;
  walked: number;
}
export type GoalId = 'rock' | 'earth' | 'rover' | 'power' | 'core' | 'soil' | 'scan' | 'board' | 'floor' | 'clay' | 'dunes' | 'cache';
export interface Goal {
  id: GoalId;
  x: number;
  z: number;
  done: boolean;
}
export interface Place {
  ground: Ground;
  /** Gravity, m/s². */
  g: number;
  radius: number;
  /** Where Earth stands in the sky, if it can be seen. */
  earth: { azimuth: number; elevation: number } | null;
}
/** A lap through gates against the clock. */
export interface Race {
  gates: Array<[number, number]>;
  /** Direction of travel through each gate. */
  ways: number[];
  /** Two poles for each gate, left first. */
  poles: Array<{ x: number; z: number; down: boolean }>;
  next: number;
  time: number;
  done: boolean;
}
export const GATE = 5.5;
/** Space between the two poles of a gate, m. */
export const GATE_WIDTH = GATE * 1.7;
/** Added to the race time for every pole knocked over, s. */
const POLE_PENALTY = 3;
/** Something that stops a rover or a walker. Posts are only knocked over. */
interface Solid {
  x: number;
  z: number;
  r: number;
  what: 'ship' | 'relic' | 'rover' | 'crew' | 'rock' | 'post';
  /** Middle of the whole object, when this is only a part of it. */
  mid?: [number, number];
  knock?: () => void;
}
export interface Find {
  x: number;
  z: number;
  done: boolean;
}
/** From here the scanner shows where the find lies, m. */
export const CLOSE = 60;
export type AlertKind = 'flare' | 'dust';
export interface SurfaceState {
  landed: [number, number];
  walker: Astronaut;
  rover: Rover;
  riding: boolean;
  goals: Goal[];
  drill: Drill | null;
  core: number;
  alert: AlertKind | null;
  /** Choice made in the storm, 0 to 2. */
  choice: number | null;
  samples: number;
}
export type Intent =
  | { kind: 'walk' | 'drive'; x: number; z: number }
  | { kind: 'ride' | 'leave' | 'act' | 'aim' | 'right' | 'none'; x: number; z: number };

/** Reach of an astronaut's tools, and of the tools on a rover. */
export const REACH = 3;
export const ROVER_REACH = 7;
export const WALK_SPEED = 3.2;
/** Radius of an old lander with its legs, m. */
const RELIC_SIZE = 4.4;
const TURN = 1.5;
/** Goals done with the rover's tools. The others are done on foot. */
const BY_ROVER = new Set<GoalId>(['power', 'core', 'soil', 'scan', 'floor', 'clay', 'dunes', 'cache']);
const DRILLED = new Set<GoalId>(['core', 'clay']);

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Surface {
  landed: [number, number];
  walker: Astronaut;
  rover: Rover;
  riding = false;
  goals: Goal[] = [];
  drill: Drill | null = null;
  core = 0;
  alert: AlertKind | null = null;
  choice: number | null = null;
  samples = 0;
  /** Full power while driving. */
  boost = false;
  /** Lamp on the helmet. */
  helmet = false;
  /** People are outside here, not only machines. */
  readonly manned: boolean;
  /** The second vehicle, parked or waiting for orders. */
  other: { spec: RoverSpec; rover: Rover } | null = null;
  /** The player steers the robot from afar. */
  remote = false;
  /** While steering the robot: sits in the crew rover. */
  seated = false;
  finds: Find[] = [];
  /** Where the crew mate works and where the flag stands. */
  mate: [number, number];
  flag: { x: number; z: number; down: boolean };
  /** Seconds of work with a hand tool or a robot arm that are left, and what it brings. */
  sampling = 0;
  private yields: (() => void) | null = null;
  /** Force of the last knock, 0 to 1. It fades within a second. */
  shock = 0;
  private hush = 0;
  race: Race | null = null;
  private air = 0;
  readonly layers: Layer[];
  private nav: Nav | null = null;
  private way: { key: string; field: Field } | null = null;
  private stuck = 0;
  private backing = 0;

  /** `keep` is the radius of the parked lander, 0 when there is none. */
  constructor(readonly place: Place, landed: [number, number], public spec: RoverSpec, readonly keep: number, plan: GoalId[], readonly auto: boolean, private say: (text: string) => void, robot: RoverSpec | null = null, readonly relic: Relic | null = null) {
    this.landed = landed;
    this.manned = spec.crewed;
    this.layers = spec.crewed ? MOON_LAYERS : MARS_LAYERS;
    const [x, z] = landed;
    const spot = keep > 0 ? this.best(15, 24, (px, pz, s) => -s - 0.02 * Math.hypot(px - x, pz - z), 12) ?? [x + 16, z] : landed;
    const away = Math.atan2(spot[1] - z, spot[0] - x);
    this.rover = parkRover(place.ground, spot[0], spot[1], keep > 0 ? away : 0);
    this.walker = { x: x + Math.cos(away) * (keep + 4), z: z + Math.sin(away) * (keep + 4), hop: 0, vx: 0, vy: 0, vz: 0, yaw: away, pitch: 0, walked: 0 };
    this.riding = !spec.crewed;
    if (robot) {
      const [rx, rz] = this.best(15, 26, (px, pz, s) => (Math.hypot(px - spot[0], pz - spot[1]) < 9 ? -Infinity : -s - 0.1 * Math.hypot(px - spot[0], pz - spot[1])), 11) ?? [x - 16, z];
      this.other = { spec: robot, rover: parkRover(place.ground, rx, rz, Math.atan2(rz - z, rx - x)) };
    }
    if (plan.length) this.goals = this.choose(plan);
    const first = this.goals[0];
    if (first) {
      const a = Math.atan2(first.z - z, first.x - x);
      Object.assign(this.walker, { x: x + Math.cos(a) * (keep + 4), z: z + Math.sin(a) * (keep + 4), yaw: a });
      if (!spec.crewed) this.rover.yaw = a;
    }
    const face = this.walker.yaw;
    const near = (a: number) => Math.min(...[this.rover, this.other?.rover, relic].map((r) => (r ? Math.hypot(x + Math.cos(a) * 17 - r.x, z + Math.sin(a) * 17 - r.z) : Infinity)));
    const side = [0.62, -0.62, 1.3, -1.3].map((d) => face + d).reduce((a, b) => (near(b) > near(a) + 4 ? b : a));
    this.mate = [x + Math.cos(side) * 17, z + Math.sin(side) * 17];
    this.flag = { x: x + Math.cos(side + 0.1) * 19.5, z: z + Math.sin(side + 0.1) * 19.5, down: false };
  }
  snapshot(): SurfaceState {
    const { landed, walker, rover, riding, goals, drill, core, alert, choice, samples } = this;
    return structuredClone({ landed, walker, rover, riding, goals, drill, core, alert, choice, samples });
  }
  restore(s: SurfaceState): this {
    const rover = { ...this.rover, ...s.rover };
    // Checkpoints saved before the lights and legs existed lack those values.
    return Object.assign(this, structuredClone({ ...s, rover }));
  }

  // ------------------------------------------------------------ places

  private slope(x: number, z: number, r = 2): number {
    return footing(this.place.ground, x, z, r).slope;
  }
  private light(x: number, z: number): number {
    return this.place.ground.light?.(x, z) ?? 1;
  }
  /** Best point between two distances from the lander by some score; -Infinity rejects it. */
  private best(from: number, to: number, score: (x: number, z: number, slope: number) => number, step = 14): [number, number] | null {
    const [x, z] = this.landed;
    let top = -Infinity;
    let at: [number, number] | null = null;
    for (let r = from; r <= to; r += step) {
      const n = Math.max(12, Math.round((2 * Math.PI * r) / step));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        const s = this.slope(px, pz);
        if (s > 13 || this.atOld(px, pz, RELIC_SIZE + 6)) continue;
        const v = score(px, pz, s);
        if (v > top) {
          top = v;
          at = [px, pz];
        }
      }
    }
    return at;
  }
  private choose(plan: GoalId[]): Goal[] {
    const { ground, earth } = this.place;
    const [lx, lz] = this.landed;
    const home = this.map.field(lx, lz);
    const can = (x: number, z: number) => this.map.cost(home, x, z) < 1600;
    const taken: Array<[number, number]> = [];
    const apart = (x: number, z: number, d: number) => taken.every(([a, b]) => Math.hypot(a - x, b - z) > d);
    /** Way from the previous place: long drives are dull. */
    const last = (x: number, z: number) => Math.hypot(x - (taken[taken.length - 1]?.[0] ?? lx), z - (taken[taken.length - 1]?.[1] ?? lz));
    const find = (id: GoalId): [number, number] => {
      const h = (x: number, z: number) => ground.height(x, z);
      const d = (x: number, z: number) => Math.hypot(x - lx, z - lz);
      const dark = (x: number, z: number) => this.light(x, z) < 0.1;
      const bright = (x: number, z: number) => this.light(x, z) > 0.8;
      const pick = (from: number, to: number, ok: (x: number, z: number) => boolean, value: (x: number, z: number, s: number) => number, gap = 0) =>
        this.best(from, to, (x, z, s) => (ok(x, z) && can(x, z) && apart(x, z, gap) ? value(x, z, s) - 0.05 * last(x, z) : -Infinity));
      const any = pick(100, 300, () => true, (x, z, s) => -s, 90) ?? pick(40, 700, () => true, (x, z, s) => -s, 30) ?? [lx + 40, lz];
      switch (id) {
        case 'rock':
          return this.best(24, 80, (x, z, s) => (bright(x, z) && this.seesEarth(x, z) ? 100 : bright(x, z) ? 40 : 0) - s - d(x, z) * 0.3, 8) ?? any;
        case 'earth': {
          const [rx, rz] = taken[taken.length - 1] ?? this.landed;
          return this.best(20, 260, (x, z) => (this.seesEarth(x, z) ? -Math.hypot(x - rx, z - rz) : -Infinity), 8) ?? [rx, rz];
        }
        case 'rover':
          return [this.rover.x, this.rover.z];
        case 'power':
          return pick(130, 420, bright, (x, z, s) => h(x, z) - s * 0.5 - d(x, z) * 0.05, 60) ?? any;
        case 'core':
          return pick(110, 560, dark, (x, z, s) => -s - d(x, z) * 0.06, 90) ?? pick(110, 560, () => true, (x, z) => -this.light(x, z) * 100 - d(x, z) * 0.05) ?? any;
        case 'soil':
          return pick(120, 360, bright, (x, z, s) => -s * 2 - d(x, z) * 0.02, 120) ?? any;
        case 'scan':
          return pick(110, 600, dark, (x, z, s) => -s - d(x, z) * 0.05, 140) ?? any;
        case 'clay':
          return pick(110, 320, () => true, (x, z, s) => h(x, z) * 0.6 - s, 90) ?? any;
        case 'dunes':
          return pick(100, 300, () => true, (x, z, s) => -h(x, z) - s, 90) ?? any;
        case 'board':
          return [lx, lz];
        default:
          return any;
      }
    };
    return plan.map((id) => {
      const [x, z] = find(id);
      if (id !== 'board' && id !== 'rover') taken.push([x, z]);
      return { id, x, z, done: false };
    });
  }
  /** True when no hill hides Earth from an astronaut standing here. */
  seesEarth(x: number, z: number): boolean {
    const { earth, ground, radius } = this.place;
    if (!earth) return true;
    const a = earth.azimuth * DEG;
    const rise = Math.tan(earth.elevation * DEG);
    const eye = ground.height(x, z) + 1.7;
    for (let r = 4; r < 60_000; r *= 1.05) {
      const top = ground.height(x + Math.cos(a) * r, z + Math.sin(a) * r) - (r * r) / (2 * radius);
      if (top - eye > r * rise) return false;
    }
    return true;
  }
  private get map(): Nav {
    return (this.nav ??= new Nav(this.place.ground, ...this.landed));
  }

  // ------------------------------------------------------------ readouts

  get goal(): Goal | null {
    return this.goals.find((g) => !g.done) ?? null;
  }
  /** Position of whoever the player steers. */
  get here(): [number, number] {
    return this.riding ? [this.rover.x, this.rover.z] : [this.walker.x, this.walker.z];
  }
  distance(x: number, z: number): number {
    const [a, b] = this.here;
    return Math.hypot(x - a, z - b);
  }
  get goalDistance(): number {
    const g = this.goal;
    return g ? this.distance(g.x, g.z) : Infinity;
  }
  /** Angle between the astronaut's view and Earth, radians. */
  get earthAngle(): number {
    const { earth } = this.place;
    if (!earth) return 0;
    return Math.hypot(wrap(earth.azimuth * DEG - this.walker.yaw), earth.elevation * DEG - this.walker.pitch);
  }
  /** What has to happen next to finish the current goal. */
  get intent(): Intent {
    const { rover, riding } = this;
    const g = this.goal;
    if (rover.tipped) return { kind: riding ? 'right' : this.distance(rover.x, rover.z) < 4 ? 'right' : 'walk', x: rover.x, z: rover.z };
    if (!g) return { kind: 'none', x: 0, z: 0 };
    const d = this.goalDistance;
    if (BY_ROVER.has(g.id) || (g.id === 'board' && !riding && d > 90)) {
      if (riding) return { kind: BY_ROVER.has(g.id) && d < ROVER_REACH ? 'act' : 'drive', x: g.x, z: g.z };
      return { kind: this.nearRover ? 'ride' : 'walk', x: rover.x, z: rover.z };
    }
    if (g.id === 'rover') return { kind: riding ? 'act' : this.nearRover ? 'ride' : 'walk', x: rover.x, z: rover.z };
    if (riding) return { kind: d < 17 ? 'leave' : 'drive', x: g.x, z: g.z };
    if (d < (g.id === 'board' ? this.keep + 2 : REACH)) return { kind: g.id === 'earth' && this.earthAngle > 9 * DEG ? 'aim' : 'act', x: g.x, z: g.z };
    return { kind: 'walk', x: g.x, z: g.z };
  }
  get nearRover(): boolean {
    return Math.hypot(this.walker.x - this.rover.x, this.walker.z - this.rover.z) < 4;
  }
  get busy(): boolean {
    return this.drill !== null || this.alert !== null || this.sampling > 0;
  }

  // ------------------------------------------------------------ orders

  /** Gets on or off the rover. */
  mount(): boolean {
    if (!this.spec.crewed || this.busy) return false;
    const { rover, walker } = this;
    if (this.riding) {
      if (Math.abs(rover.v) > 0.6 || rover.airborne) return false;
      this.riding = false;
      this.race = null;
      const side = rover.yaw + Math.PI / 2;
      Object.assign(walker, { x: rover.x + Math.cos(side) * 2.4, z: rover.z + Math.sin(side) * 2.4, vx: 0, vz: 0, hop: 0, vy: 0, yaw: rover.yaw, pitch: 0 });
      rover.v = 0;
      return true;
    }
    if (!this.nearRover) return false;
    this.riding = true;
    if (this.goal?.id === 'rover') this.finish(this.goal);
    return true;
  }
  /** Hands the controls to the robot, or takes them back. */
  swap(): boolean {
    if (!this.other || this.busy) return false;
    const { spec, rover } = this;
    this.race = null;
    this.air = 0;
    Object.assign(this, { spec: this.other.spec, rover: this.other.rover, other: { spec, rover } });
    this.remote = !this.remote;
    if (this.remote) this.seated = this.riding;
    this.riding = this.remote || this.seated;
    return true;
  }
  /** Lamps of whatever the player steers. */
  toggleLights(): void {
    if (!this.riding) this.helmet = !this.helmet;
    else if (this.spec.lamps) this.rover.lights = !this.rover.lights;
    else this.say(`${this.spec.name} has no headlights. It sleeps through the night.`);
  }
  get lit(): boolean {
    return this.riding ? this.rover.lights : this.helmet;
  }
  /** Goes from low to normal to high and back to low. */
  nextStance(): void {
    if (!this.riding) return;
    if (!this.spec.raise) return this.say(`${this.spec.name} has a fixed height.`);
    this.rover.stance = STANCES[(STANCES.indexOf(this.rover.stance) + 1) % STANCES.length];
  }
  /** Hides three things to find around the landing place, one of them in shadow if there is any. */
  scatter(): void {
    const [lx, lz] = this.landed;
    const home = this.map.field(lx, lz);
    for (const [from, to, dark] of [[70, 150, false], [120, 260, true], [180, 330, false]] as const) {
      const spot = (far: number) => this.best(from, to, (x, z, s) => (this.finds.some((f) => Math.hypot(f.x - x, f.z - z) < 90) || this.atOld(x, z, 25) || this.map.cost(home, x, z) > far ? -Infinity : -s * 0.6 + (dark ? 40 * (1 - this.light(x, z)) : 0) + 9 * Math.sin(x * 0.7 + z * 1.3)));
      // On rough ground the planner may see no gentle way out. Then any level place will do.
      const at = spot(1600) ?? spot(Infinity);
      if (at) this.finds.push({ x: at[0], z: at[1], done: false });
    }
  }
  /** The closest thing not yet found, and how far it is. */
  get nearest(): { find: Find; d: number } | null {
    let top: { find: Find; d: number } | null = null;
    for (const find of this.finds) {
      const d = this.distance(find.x, find.z);
      if (!find.done && (!top || d < top.d)) top = { find, d };
    }
    return top;
  }
  private atOld(x: number, z: number, d: number): boolean {
    return !!this.relic && Math.hypot(x - this.relic.x, z - this.relic.z) < d;
  }
  /** Close enough to an old lander to read its plate, and it has not been looked at yet. */
  get atRelic(): boolean {
    return !!this.relic && !this.relic.done && this.atOld(...this.here, RELIC_SIZE + ROVER_REACH - 1);
  }
  get atFind(): boolean {
    return (this.nearest?.d ?? Infinity) < (this.riding ? ROVER_REACH : REACH);
  }
  /** Sets out eight gates in a ring that starts ahead of the rover. */
  startRace(): boolean {
    const { x, z, yaw } = this.rover;
    const reach = this.map.field(x, z);
    const gates: Array<[number, number]> = [];
    const wide = 110;
    const [cx, cz] = [x - Math.sin(yaw) * wide, z + Math.cos(yaw) * wide];
    for (let i = 1; i <= 8; i++) {
      let top = -Infinity;
      let at: [number, number] | null = null;
      for (let r = 0.65; r <= 1.36; r += 0.1) {
        for (let da = -0.2; da <= 0.21; da += 0.1) {
          const a = yaw - Math.PI / 2 + (i / 8) * 2 * Math.PI + da;
          const [px, pz] = [cx + Math.cos(a) * wide * r, cz + Math.sin(a) * wide * r];
          const s = this.slope(px, pz);
          if (s > 13 || this.map.cost(reach, px, pz) > 1500 || Math.hypot(px - this.landed[0], pz - this.landed[1]) < this.keep + 8 || this.atOld(px, pz, 14)) continue;
          const v = -s - Math.abs(r - 1) * 12 - Math.abs(da) * 10;
          if (v > top) [top, at] = [v, [px, pz]];
        }
      }
      if (at) gates.push(at);
    }
    if (gates.length < 4) {
      this.say('The ground is too steep here for a race. Try a flatter place.');
      return false;
    }
    const ways = gates.map(([gx, gz], i) => {
      const [bx, bz] = gates[i - 1] ?? [x, z];
      const [nx, nz] = gates[i + 1] ?? [gx, gz];
      return Math.atan2(nz - bz, nx - bx);
    });
    const poles = gates.flatMap(([gx, gz], i) => [-1, 1].map((k) => ({ x: gx - Math.sin(ways[i]) * k * (GATE_WIDTH / 2), z: gz + Math.cos(ways[i]) * k * (GATE_WIDTH / 2), down: false })));
    this.race = { gates, ways, poles, next: 0, time: 0, done: false };
    this.say('Go! Hold {R} for full power.');
    return true;
  }
  private runRace(h: number): void {
    const r = this.race;
    if (!r || r.done) return;
    r.time += h;
    const [x, z] = r.gates[r.next];
    if (Math.hypot(this.rover.x - x, this.rover.z - z) > GATE) return;
    r.next++;
    r.done = r.next === r.gates.length;
  }
  look(yaw: number, pitch: number): void {
    this.walker.yaw += yaw;
    this.walker.pitch = clamp(this.walker.pitch + pitch, -1.2, 1.2);
  }
  /** A push with both feet: the same jump that lifts 13 cm on Earth. */
  hop(): void {
    if (!this.riding && this.walker.hop === 0) this.walker.vy = 1.6;
  }
  /** Does the next useful thing here. Returns true when something happened. */
  act(): boolean {
    if (this.busy) return false;
    const { kind } = this.intent;
    if (kind === 'right') {
      rightRover(this.rover, this.place.ground);
      this.say(this.spec.legs ? 'The robot pushed itself up with its legs.' : 'Two of you set the rover back on its wheels.');
      return true;
    }
    if (kind === 'ride' || kind === 'leave') return this.mount();
    if (kind !== 'act') return false;
    const g = this.goal!;
    if (DRILLED.has(g.id)) {
      this.rover.v = 0;
      this.drill = startDrill(this.layers, this.spec.crewed ? -170 : -60, this.auto);
      return true;
    }
    if (DUG.has(g.id)) this.sample(() => this.finish(g));
    else this.finish(g);
    return true;
  }
  /** Spends a few seconds on the ground here, then calls `then`. */
  sample(then: () => void): void {
    this.sampling = SAMPLE_TIME;
    this.yields = then;
    this.rover.v = 0;
    this.walker.vx = this.walker.vz = 0;
  }
  decide(choice: number): void {
    if (!this.alert) return;
    this.choice = choice;
    this.alert = null;
  }
  private finish(g: Goal): void {
    g.done = true;
    this.say(DONE[g.id]);
  }

  // ------------------------------------------------------------ clock

  /** The vehicle nobody steers holds its brakes. */
  private park(r: Rover, spec: RoverSpec, h: number): void {
    if (!r.tipped) drive(r, spec, this.place.ground, this.place.g, 0, 0, h);
  }
  /** walk, turn and side are -1 to 1: forward and right are positive. `drilling` holds the drill down. `face` turns the astronaut to a bearing. */
  step(h: number, walk: number, turn: number, drilling = false, side = 0, face: number | null = null): void {
    if (this.alert) return;
    if (this.other) this.park(this.other.rover, this.other.spec, h);
    if (this.sampling > 0) {
      this.sampling = Math.max(0, this.sampling - h);
      if (this.sampling === 0) this.yields?.();
      return;
    }
    if (this.drill) {
      const d = this.drill;
      if (!d.auto) d.running = drilling;
      if (stepDrill(d, this.layers, h)) {
        this.core = coreQuality(d);
        this.drill = null;
        this.finish(this.goal!);
        if (this.choice === null) this.alert = this.spec.crewed ? 'flare' : 'dust';
      }
      return;
    }
    if (this.riding) {
      const r = this.rover;
      drive(r, this.spec, this.place.ground, this.place.g, walk, turn, h, this.boost);
      this.collide(r, h);
      this.runRace(h);
      if (r.airborne) this.air += h;
      else {
        if (this.air > 0.8 && !r.tipped) this.say(`Jump: ${this.air.toFixed(1)} seconds with no wheel on the ground.`);
        this.air = 0;
      }
    } else {
      this.park(this.rover, this.spec, h);
      this.stroll(h, walk, turn, side, face);
    }
  }
  private solids(me: Rover | null): Solid[] {
    const list: Solid[] = [];
    if (this.keep) list.push({ x: this.landed[0], z: this.landed[1], r: this.keep, what: 'ship' });
    if (this.relic) list.push({ x: this.relic.x, z: this.relic.z, r: RELIC_SIZE, what: 'relic' });
    for (const u of [this, this.other]) {
      if (!u || u.rover === me) continue;
      // A long body counts as two discs.
      const { x, z, yaw } = u.rover;
      for (const k of [0.8, -0.8]) list.push({ x: x + Math.cos(yaw) * k, z: z + Math.sin(yaw) * k, r: u.spec.track / 2 + 0.1, what: 'rover', mid: [x, z] });
    }
    if (this.manned) {
      list.push({ x: this.mate[0], z: this.mate[1], r: 0.35, what: 'crew' });
      const { walker, flag } = this;
      if (me && this.remote && !this.seated) list.push({ x: walker.x, z: walker.z, r: 0.35, what: 'crew' });
      if (!flag.down) list.push({ x: flag.x, z: flag.z, r: 0.05, what: 'post', knock: () => { flag.down = true; this.say('You knocked the flag over.'); } });
    }
    for (const g of this.goals) {
      const r = { rock: g.done ? 0.5 : 0.7, floor: 0.7, power: g.done ? 0.5 : 0, soil: g.done ? 1.1 : 0 }[g.id as string];
      if (r) list.push({ x: g.x, z: g.z, r, what: 'rock' });
    }
    for (const f of this.finds) list.push({ x: f.x, z: f.z, r: f.done ? 0.35 : 0.6, what: 'rock' });
    const { race } = this;
    if (race && !race.done) {
      for (const p of race.poles) {
        if (!p.down) list.push({ x: p.x, z: p.z, r: 0.05, what: 'post', knock: () => { p.down = true; race.time += POLE_PENALTY; this.say(`Pole down: ${POLE_PENALTY} seconds more.`); } });
      }
    }
    return list;
  }
  /** Stops the rover at whatever it runs into. It keeps the speed along the obstacle and bounces back a little. */
  private collide(r: Rover, h: number): void {
    this.shock = Math.max(0, this.shock - h * 1.6);
    this.hush = Math.max(0, this.hush - h);
    const [c, d] = [Math.cos(r.yaw), Math.sin(r.yaw)];
    const half = this.spec.track / 2 + 0.1;
    for (const s of this.solids(r)) {
      for (const end of [0.8, -0.8]) {
        const [ox, oz] = [r.x + c * end - s.x, r.z + d * end - s.z];
        const far = Math.hypot(ox, oz);
        const deep = s.r + half - far;
        if (deep <= 0 || far === 0) continue;
        if (s.knock) {
          s.knock();
          r.v *= 0.85;
          this.shock = Math.max(this.shock, 0.3);
          break;
        }
        const [nx, nz] = [ox / far, oz / far];
        r.x += nx * deep;
        r.z += nz * deep;
        const along = c * nx + d * nz;
        const into = -r.v * along;
        if (into <= 0) continue;
        // The first touch throws the rover back. After that it only rubs, and slides along if it can.
        if (into > 0.6 && this.hush === 0) {
          r.v *= 1 - 1.25 * Math.abs(along);
          this.shock = Math.max(this.shock, clamp(into / 4, 0, 1));
          // The story of an old lander stays on the screen.
          if (s.what !== 'relic' || !this.relic!.done) this.say(BUMPS[s.what]);
        } else r.v *= 1 - 0.25 * along ** 4;
        this.hush = 1;
      }
    }
  }
  /** Keeps a walker outside everything solid. A good jump clears a rock. */
  private stop(w: Astronaut): void {
    for (const s of this.solids(null)) {
      const [ox, oz] = [w.x - s.x, w.z - s.z];
      const far = Math.hypot(ox, oz);
      const least = s.r + (s.what === 'ship' || s.what === 'relic' ? 0.6 : 0.3);
      if (far >= least || far === 0 || (s.what === 'rock' && w.hop > 0.5)) continue;
      const [nx, nz] = [ox / far, oz / far];
      w.x = s.x + nx * least;
      w.z = s.z + nz * least;
      const into = Math.min(0, w.vx * nx + w.vz * nz);
      w.vx -= into * nx;
      w.vz -= into * nz;
      if (s.what === 'rock' || into > -0.05) continue;
      // Walking straight at something large leads around it.
      const [mx, mz] = s.mid ?? [s.x, s.z];
      const [tx, tz] = [-(w.z - mz), w.x - mx];
      const turn = (w.vx * tx + w.vz * tz < 0 ? -1 : 1) * Math.min(0.02, -into * 0.04) / Math.hypot(tx, tz);
      w.x += tx * turn;
      w.z += tz * turn;
    }
  }
  /** Keeps a point outside the parked lander. */
  private clear(p: { x: number; z: number }, keep: number): void {
    if (!this.keep) return;
    const [lx, lz] = this.landed;
    const d = Math.hypot(p.x - lx, p.z - lz);
    if (d >= keep || d === 0) return;
    p.x = lx + ((p.x - lx) / d) * keep;
    p.z = lz + ((p.z - lz) / d) * keep;
  }
  private stroll(h: number, walk: number, turn: number, side: number, face: number | null): void {
    const w = this.walker;
    const { ground, g } = this.place;
    this.look(turn * TURN * h, 0);
    if (face !== null) w.yaw += wrap(face - w.yaw) * (1 - Math.exp(-14 * h));
    const pace = WALK_SPEED / Math.max(1, Math.hypot(walk, side));
    // Low weight means little grip: speed builds and fades slowly, and not at all in the air.
    const grip = w.hop > 0 ? 0 : 1 - Math.exp(-1.6 * Math.max(g, 0.5) * h);
    w.vx += ((Math.cos(w.yaw) * walk - Math.sin(w.yaw) * side) * pace - w.vx) * grip;
    w.vz += ((Math.sin(w.yaw) * walk + Math.cos(w.yaw) * side) * pace - w.vz) * grip;
    const before = { x: w.x, z: w.z };
    w.x += w.vx * h;
    w.z += w.vz * h;
    this.stop(w);
    w.walked += Math.hypot(w.x - before.x, w.z - before.z);
    if (w.hop > 0 || w.vy > 0) {
      w.vy -= g * h;
      w.hop = Math.max(0, w.hop + w.vy * h - (ground.height(w.x, w.z) - ground.height(before.x, before.z)));
      if (w.hop === 0) w.vy = 0;
    }
  }

  /** Steers toward the next goal by itself: returns walk and turn, both -1 to 1. */
  lead(h: number): [number, number] {
    const to = this.intent;
    const { earth } = this.place;
    const w = this.walker;
    if (to.kind === 'aim' && earth) {
      w.pitch += clamp(earth.elevation * DEG - w.pitch, -h, h);
      return [0, clamp(wrap(earth.azimuth * DEG - w.yaw) * 6, -1, 1)];
    }
    if (to.kind === 'walk') {
      w.pitch += clamp(-w.pitch, -h, h);
      const off = wrap(this.around(w.x, w.z, to.x, to.z, 8) - w.yaw);
      return [Math.abs(off) > 0.7 ? 0 : 1, clamp(off * 6, -1, 1)];
    }
    if (to.kind !== 'drive') return [0, 0];
    return this.steer(to.x, to.z, h);
  }
  /** Bearing to a point, bent around the lander when it stands in the way. */
  private around(x: number, z: number, tx: number, tz: number, margin: number): number {
    const want = Math.atan2(tz - z, tx - x);
    const [lx, lz] = [this.landed[0] - x, this.landed[1] - z];
    const near = Math.hypot(lx, lz);
    if (!this.keep || near > this.keep + margin || Math.hypot(tx - this.landed[0], tz - this.landed[1]) < 1) return want;
    const off = wrap(Math.atan2(lz, lx) - want);
    return Math.abs(off) < 1.1 ? want - Math.sign(off || 1) * (1.1 - Math.abs(off)) : want;
  }
  private steer(x: number, z: number, h: number): [number, number] {
    const r = this.rover;
    const key = `${Math.round(x)},${Math.round(z)}`;
    if (this.way?.key !== key) this.way = { key, field: this.map.field(x, z) };
    const next = Math.hypot(x - r.x, z - r.z) < 26 ? [x, z] : this.map.ahead(this.way.field, r.x, r.z) ?? [x, z];
    const off = wrap(this.around(r.x, r.z, next[0], next[1], 12) - r.yaw);
    if (this.backing > 0) {
      this.backing -= h;
      return [-1, 0.6];
    }
    this.stuck = Math.abs(r.v) < 0.25 && Math.abs(off) < 0.8 ? this.stuck + h : 0;
    if (this.stuck > 3) {
      this.stuck = 0;
      this.backing = 2.5;
    }
    const go = Math.abs(off) > 0.9 ? 0 : clamp(1.15 - Math.abs(off), 0.3, 1);
    return [go * clamp(Math.hypot(x - r.x, z - r.z) / 14, 0.35, 1), clamp(off * 2.2, -1, 1)];
  }
}

export const SAMPLE_TIME = 3.4;
/** Tasks that need a tool in the ground. */
const DUG = new Set<GoalId>(['rock', 'floor', 'soil']);
const BUMPS: Record<Solid['what'], string> = {
  ship: 'You ran into the ship.', relic: 'Careful. This lander has stood here for more than fifty years.', rover: 'You ran into the other vehicle.', crew: 'Careful, that is your crew mate.', rock: 'The rock is harder than the wheel.', post: '',
};
const DONE: Record<GoalId, string> = {
  rock: 'Sample bagged. It may be older than any rock on Earth.',
  earth: 'Got it. Everyone you know is in that picture.',
  rover: 'You are on board. No astronaut has driven on the Moon since 1972.',
  power: 'Panels up. They face the horizon, where the Sun circles.',
  core: 'A metre of soil, still frozen.',
  soil: 'Bags filled. Soil is the cheapest radiation shield there is.',
  scan: 'Fewer neutrons come back here: hydrogen lies below.',
  board: 'Hatch closed.',
  floor: 'Dark lava rock. The lake came after it.',
  clay: 'The core is sealed in its tube. Mud like this can keep traces of life.',
  dunes: 'Fine dark sand, still moving with the wind.',
  cache: 'Tubes on the ground. A later mission could bring them home.',
};
