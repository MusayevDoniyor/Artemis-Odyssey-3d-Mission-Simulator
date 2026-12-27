import * as THREE from 'three';
import { DECK_HEIGHT, fuse, loadCrewModule, materials, mesh, strut } from '../flight/craft';
import { Fireball, FlightScene } from '../flight/scene';
import { loadLivery } from '../hangar/livery';
import { loadFlag } from '../hangar/flags';
import { freeModel, letters } from '../hangar/paint';
import { buildRocket, type RocketModel } from '../hangar/rocket';
import type { Mission } from '../sim/artemis2/mission';
import { clamp, DEG, EARTH } from '../sim/artemis2/constants';
import type { Launch } from '../sim/rocket/launch';
import type { RocketSpec } from '../sim/rocket/spec';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The Artemis launch site, sky and Earth, with any other rocket on the pad. */
export class RocketScene extends FlightScene {
  private model: RocketModel | null = null;
  private m = materials();
  private crew: THREE.Object3D | null = null;
  private shownFor: Launch | null = null;
  private strapsOn = true;
  private coverOn = true;
  private stage = 0;
  private tower: THREE.Group | null = null;

  constructor(canvas: HTMLCanvasElement, private spec: RocketSpec) {
    super(canvas);
  }
  async load(): Promise<void> {
    [this.crew] = await Promise.all([loadCrewModule(this.m), letters(), loadFlag(loadLivery(this.spec.id).flag)]);
    if (this.disposed) return;
    this.put();
    await this.warm();
  }
  /** Stands a fresh rocket on the pad. */
  private put() {
    if (this.model) {
      this.pivot.remove(this.model.root);
      freeModel(this.model.root);
    }
    for (const d of this.debris) d.object.removeFromParent();
    this.debris = [];
    this.fire?.dispose();
    this.fire = null;
    this.model = buildRocket(this.m, this.spec, this.crew, loadLivery(this.spec.id));
    this.body = this.model.root;
    this.pivot.add(this.model.root);
    this.strapsOn = this.coverOn = true;
    this.stage = 0;
    this.shot = '';
    if (!this.tower) {
      this.tower = this.buildTower(this.model.height, this.spec.stages[0].d / 2);
      this.ground.add(this.tower);
    }
  }
  /** Steel tower and launch table sized to the rocket. */
  private buildTower(height: number, r: number): THREE.Group {
    const g = new THREE.Group();
    const wide = Math.max(3.5, height * 0.055);
    const x = -(r + wide + 5 + (this.spec.straps ? this.spec.straps.d : 0));
    const top = height * 0.94;
    const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + (a * wide) / 2, (b * wide) / 2]);
    const floors = Math.max(6, Math.round(top / (wide * 1.1)));
    for (let k = 0; k < 4; k++) {
      const [ax, az] = legs[k];
      const [bx, bz] = legs[(k + 1) % 4];
      g.add(strut(v(ax, -DECK_HEIGHT, az), v(ax, top, az), 0.28, this.m.dark));
      for (let i = 0; i < floors; i++) {
        const [y0, y1] = [(top * i) / floors, (top * (i + 1)) / floors];
        g.add(strut(v(ax, y1, az), v(bx, y1, bz), 0.12, this.m.dark), strut(i % 2 ? v(ax, y0, az) : v(bx, y0, bz), i % 2 ? v(bx, y1, bz) : v(ax, y1, az), 0.1, this.m.dark));
      }
    }
    for (const share of [0.45, 0.82]) {
      const arm = mesh(new THREE.BoxGeometry(-x - r - wide / 2 - 0.6, 1.1, 1.3), this.m.steel, top * share);
      arm.position.x = (x + wide / 2 - r - 0.6) / 2;
      g.add(arm);
    }
    // The table has a hole for the exhaust.
    const hole = r + 1.5 + (this.spec.straps ? this.spec.straps.d + 0.5 : 0);
    const deck = mesh(new THREE.CylinderGeometry(hole + 7, hole + 8, 2.2, 8, 1, true), this.m.dark, -1.7);
    const lid = mesh(new THREE.RingGeometry(hole, hole + 7, 8), this.m.dark, -0.6);
    lid.rotation.x = -Math.PI / 2;
    g.add(deck, lid);
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      g.add(strut(v(Math.cos(a) * (hole + 5), -2, Math.sin(a) * (hole + 5)), v(Math.cos(a) * (hole + 6), -DECK_HEIGHT - 1, Math.sin(a) * (hole + 6)), 0.8, this.m.dark));
    }
    fuse(g);
    return g;
  }
  /** Bottom of what is still flying, metres above the first engines. */
  private get bottom(): number {
    return this.spec.stages.slice(0, this.stage).reduce((s, x) => s + x.h, 0);
  }
  protected framing(shot: string): [number, number, number, number] {
    const { height } = this.model!;
    const mid = (this.bottom + height) / 2;
    const long = height - this.bottom;
    return shot === 'pad' ? [height * 0.47, height * 2.3, 1.15, -0.03] : shot === 'boost' ? [height * 0.42, height * 2.4, 1.25, -0.08] : [mid, Math.max(26, long * 2.4), 2.35, 0.14];
  }
  protected mount(): [number, number] {
    const s = this.spec.stages[this.stage];
    return [s.d / 2, this.bottom + s.h * 0.86];
  }

  follow(l: Launch, dt: number) {
    if (!this.model || this.disposed) return;
    if (l !== this.shownFor) {
      if (this.shownFor) this.put();
      this.shownFor = l;
    }
    this.clock += dt;
    const f = l.flight;
    const { model } = this;
    const still = v(0, 0, 0);
    if (!f.straps && this.strapsOn) {
      this.strapsOn = false;
      for (const s of model.straps) {
        const out = s.position.clone().setY(0).normalize();
        this.detach(s, { velocity: out.clone().multiplyScalar(11).setY(-8), spin: v(out.z * 0.12, 0, -out.x * 0.12) });
      }
    }
    if (!f.covered && this.coverOn) {
      this.coverOn = false;
      const halves = [...model.shed.children];
      if (this.spec.load.kind === 'fairing') {
        const y = model.shed.position.y;
        for (const h of halves) {
          const side = h === halves[0] ? 1 : -1;
          h.position.y += y;
          this.detach(h, { velocity: v(0, -2, side * 7), spin: v(side * 0.3, 0, 0.05) });
        }
      } else this.detach(model.shed, { velocity: v(3, 40, 0), spin: v(0, 0, -0.15) });
    }
    if (f.stage !== this.stage) {
      this.detach(model.stages[this.stage], { velocity: v(0, -16, 0), spin: v(0, 0, 0.02) });
      this.stage = f.stage;
      this.view.distance = this.framing('core')[1];
    }
    const broken = l.result && !l.result.success && l.result.failure === 'aero';
    if (broken && !this.fire) {
      this.fire = new Fireball(Math.max(0.4, model.height / 98));
      this.local.add(this.fire.group);
      for (const [i, o] of [...model.stages.slice(this.stage), model.cap, ...(this.strapsOn ? model.straps : [])].entries()) {
        this.detach(o, { velocity: v(Math.sin(i * 2.4) * 14, Math.cos(i * 3.1) * 9, Math.cos(i * 1.7) * 14), spin: v(Math.sin(i) * 0.7, 0, Math.cos(i * 2) * 0.7) });
      }
      if (this.coverOn) this.detach(model.shed, { velocity: v(0, 55, 0), spin: still });
    }
    // The shared sky, ground and camera only read where the vehicle is and whether it still sits on its first stage.
    const like = {
      phase: l.result ? 'done' : l.flying ? 'ascent' : 'pad', flight: null, entry: null, time: f.t, warp: l.warp,
      ascent: { theta: f.theta, r: f.r, pitch: f.pitch, status: 'flying', srbAttached: f.stage === 0 },
    } as unknown as Mission;
    const alt = f.r - EARTH.radius;
    this.pivot.rotation.z = -f.pitch * DEG;
    this.updateCamera(like, dt, alt);
    this.updateSpace(like, f.theta, alt);
    this.updateGround(like, alt, dt);
    model.root.position.y = -this.focus;
    const thin = clamp((alt - 8_000) / 57_000, 0, 1);
    const early = l.count !== null && l.count < 2.5 ? 1 - l.count / 2.5 : 0;
    const running = l.flying && !l.result;
    model.plumes.forEach((list, i) => {
      const on = i === f.stage && f.prop[i] > 0 && f.coast === 0;
      for (const p of list) p.set(running && on ? f.throttle : i === 0 ? early : 0, i === 0 ? thin : 0.75, this.clock);
    });
    for (const p of model.strapPlumes) p.set(running ? f.strapThrottle : 0, thin * 0.8, this.clock);
    this.bloom.strength = running ? 0.38 : 0.3;
    this.fire?.update(dt);
    const rate = Math.min(l.warp, 3);
    for (const d of this.debris) {
      d.age += dt;
      d.object.position.addScaledVector(d.velocity, dt * rate);
      d.object.rotateX(d.spin.x * dt * rate);
      d.object.rotateZ(d.spin.z * dt * rate);
    }
    this.debris = this.debris.filter((d) => {
      if (d.age < 30) return true;
      d.object.removeFromParent();
      return false;
    });
    this.quality.watch(dt);
    this.composer.render(dt);
    this.photo.drawn();
  }
}
