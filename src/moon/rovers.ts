import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fuse, lathe, mesh, ring, sections, strut, type Mats } from '../flight/craft';
import type { Ground } from '../sim/lunar/ground';
import { CREW_ROVER, STRIDER, type Rover, type RoverSpec } from '../sim/world/rover';
import { BUILT, type Livery } from '../hangar/livery';
import { board, repainted } from '../hangar/paint';
import { buildConsole } from './console';

/** A drill at work: depth from 0 to 1, turning or cooling, and the time in seconds. */
export interface Work {
  depth: number;
  on: boolean;
  clock: number;
}
export interface RoverModel {
  root: THREE.Group;
  /** Where the drill meets the ground, ahead and to the right of the middle. */
  hole?: [number, number];
  pose(r: Rover, spec: RoverSpec, riding: boolean, ground: Ground, work?: Work | null): void;
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v(0, 1, 0);

function place(root: THREE.Object3D, r: Rover) {
  root.position.set(r.x, r.y, r.z);
  root.rotation.set(r.roll + (r.tipped ? Math.sign(r.roll || 1) * r.lean * 1.5 : 0), -r.yaw, r.pitch, 'YZX');
}
/** Heading of a wheel, as a turn about its upright axis. Front and rear steer opposite ways; in crab mode all agree. */
function heading(r: Rover, x: number, z: number): number {
  // Turning on the spot every wheel points along its own circle.
  if (r.mode === 'spin') return -Math.atan(x / -z);
  return r.mode === 'crab' ? -r.steer * 1.6 : -r.steer * Math.sign(x);
}
/** A rod of any length between two points that move. */
function limb(r: number, m: THREE.Material, shape: THREE.BufferGeometry = new THREE.CylinderGeometry(r, r, 1, 12)): { rod: THREE.Mesh; set: (a: THREE.Vector3, b: THREE.Vector3) => void } {
  const rod = mesh(shape, m);
  const d = v(0, 0, 0);
  return {
    rod,
    set(a, b) {
      d.copy(b).sub(a);
      const l = Math.max(1e-3, d.length());
      rod.position.copy(a).addScaledVector(d, 0.5);
      rod.scale.y = l;
      rod.quaternion.setFromUnitVectors(UP, d.divideScalar(l));
    },
  };
}
/** Lamps that share one glass, lit or dark. */
function lamps(at: THREE.Vector3[], size: number, shell: THREE.Material): { parts: THREE.Object3D[]; light: (on: boolean) => void } {
  const glass = new THREE.MeshBasicMaterial();
  const parts = at.flatMap((p) => {
    const cup = mesh(new THREE.CylinderGeometry(size * 1.25, size * 0.9, size * 1.4, 20).rotateZ(-Math.PI / 2), shell);
    cup.position.copy(p);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 10).scale(0.45, 1, 1), glass);
    lens.position.copy(p).add(v(size * 0.65, 0, 0));
    return [cup, lens];
  });
  return { parts, light: (on) => { if (on) glass.color.setRGB(7, 7.3, 7.8); else glass.color.setRGB(0.2, 0.22, 0.25); } };
}
/** A bent pipe through some points. */
const pipe = (points: THREE.Vector3[], r: number, m: THREE.Material) =>
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.12), points.length * 10, r, 10), m);
/** Coil spring of height 1 around y. */
const coil = (r: number, wire: number, turns: number) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: turns * 10 + 1 }, (_, i) => v(Math.cos(i * 0.2 * Math.PI) * r, i / (turns * 10) - 0.5, Math.sin(i * 0.2 * Math.PI) * r))), turns * 20, wire, 6);
/** Metal wheel with chevron cleats, sprung spokes and a motor in the hub, rolling about z. */
function wheelOf(radius: number, wide: number, m: Mats): THREE.Group {
  const spin = new THREE.Group();
  spin.add(mesh(new THREE.CylinderGeometry(radius * 0.97, radius * 0.97, wide, 48, 1, true).rotateX(Math.PI / 2), m.nozzle));
  for (const side of [-1, 1]) {
    for (const [r, thick, z] of [[0.97, 0.018, 0.5], [0.42, 0.014, 0.36]]) {
      const edge = ring(radius * r, 0, m.steel, thick);
      edge.rotation.x = 0;
      edge.position.z = side * wide * z;
      spin.add(edge);
    }
    for (let i = 0; i < 24; i++) {
      const a = ((i + (side > 0 ? 0.5 : 0)) / 24) * Math.PI * 2;
      const cleat = mesh(new THREE.BoxGeometry(0.022, 0.05, wide * 0.52).rotateY(side * 0.38), m.steel);
      cleat.position.set(Math.cos(a) * radius * 0.985, Math.sin(a) * radius * 0.985, side * wide * 0.25);
      cleat.rotation.z = a - Math.PI / 2;
      spin.add(cleat);
      if (i % 2) continue;
      const at = (k: number, r: number) => v(Math.cos(a + k) * radius * r, Math.sin(a + k) * radius * r, side * wide * 0.36);
      spin.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([at(0, 0.42), at(0.3, 0.62), at(0.34, 0.8), at(0.1, 0.96)]), 10, 0.011, 5), m.steel));
    }
  }
  spin.add(mesh(new THREE.CylinderGeometry(radius * 0.4, radius * 0.4, wide * 0.7, 28).rotateX(Math.PI / 2), m.dark));
  spin.add(mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.27, wide * 0.94, 24).rotateX(Math.PI / 2), m.gold));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    for (const side of [-1, 1]) {
      const bolt = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 6).rotateX(Math.PI / 2), m.steel);
      bolt.position.set(Math.cos(a) * radius * 0.33, Math.sin(a) * radius * 0.33, side * wide * 0.355);
      spin.add(bolt);
    }
  }
  fuse(spin);
  return spin;
}
/** Mudguard over a wheel; it turns with the wheel's heading but does not roll. */
function guard(radius: number, wide: number, m: Mats): THREE.Group {
  const g = new THREE.Group();
  const [from, to] = [0.32, Math.PI - 0.32];
  const shape = new THREE.Shape();
  shape.absarc(0, 0, radius + 0.105, from, to, false);
  shape.absarc(0, 0, radius + 0.085, to, from, true);
  g.add(mesh(new THREE.ExtrudeGeometry(shape, { depth: wide + 0.08, bevelEnabled: false, curveSegments: 28 }).translate(0, 0, -wide / 2 - 0.04), m.paint));
  // Stays on both sides hold it to the axle.
  for (const side of [-1, 1]) for (const a of [0.9, Math.PI - 0.9]) {
    g.add(strut(v(0, 0, side * (wide / 2 + 0.03)), v(Math.cos(a) * (radius + 0.09), Math.sin(a) * (radius + 0.09), side * (wide / 2 + 0.03)), 0.011, m.steel));
  }
  fuse(g);
  return g;
}
const boxes = (into: THREE.Object3D) => (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
  // Soft edges catch the light; sharp ones look like cardboard.
  const o = mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.035, Math.min(w, h, d) * 0.3)), mat, y);
  o.position.x = x;
  o.position.z = z;
  into.add(o);
  return o;
};

/**
 * Crew rover, forward along +x. Built here in the manner of the proposed Lunar Terrain Vehicles:
 * a flat bed on four large metal wheels, tools in front, the crew standing at the back.
 */
export function buildCrewRover(plain: Mats, suit: THREE.Object3D, look: Livery = BUILT): RoverModel {
  const m = repainted(plain, look);
  const root = new THREE.Group();
  /** Everything the wheels carry; it goes up and down on them. */
  const body = new THREE.Group();
  root.add(body);
  const part = sections(body);
  const { wheelbase, track, wheel } = CREW_ROVER;
  const box = boxes(body);
  // Two long pipes with cross pieces carry a thin ribbed floor.
  for (const z of [-0.6, 0.6]) body.add(pipe([v(-1.68, 0.86, z * 0.9), v(-1.6, 0.74, z), v(0, 0.7, z), v(1.62, 0.74, z), v(1.74, 0.88, z * 0.85)], 0.05, m.paint));
  for (const x of [-1.55, -1.05, -0.5, 0.05, 0.6, 1.1, 1.55]) body.add(strut(v(x, 0.72, -0.6), v(x, 0.72, 0.6), 0.035, m.paint));
  for (const s of [-1, 1]) body.add(strut(v(-0.5, 0.71, -0.58 * s), v(0.6, 0.71, 0.58 * s), 0.024, m.steel));
  box(0.02, 0.82, 0, 3.05, 0.05, 1.28, m.dark);
  for (let i = 0; i < 9; i++) box(0.02, 0.86, -0.56 + i * 0.14, 2.96, 0.03, 0.09, m.steel);
  body.add(pipe([v(1.68, 0.7, -0.5), v(1.82, 0.74, -0.42), v(1.82, 0.74, 0.42), v(1.68, 0.7, 0.5)], 0.03, m.dark));
  // Towers for the springs.
  for (const x of [-1.08, 1.08]) for (const z of [-0.57, 0.57]) box(x, 1.0, z, 0.14, 0.32, 0.09, m.dark);
  part('frame');
  // Batteries under white covers, with cooling fins on top that face the cold sky.
  for (const z of [-0.25, 0.25]) {
    box(0.95, 1.06, z, 0.78, 0.34, 0.47, m.paint);
    box(0.95, 1.245, z, 0.7, 0.03, 0.4, m.dark);
    for (let i = 0; i < 9; i++) box(0.65 + i * 0.075, 1.285, z, 0.014, 0.07, 0.38, m.steel);
    for (const x of [0.72, 1.18]) box(x, 1.06, z, 0.05, 0.355, 0.485, m.dark);
  }
  body.add(pipe([v(0.58, 1.05, -0.2), v(0.4, 0.95, -0.12), v(0, 0.9, -0.08), v(-0.42, 0.95, -0.04)], 0.018, m.dark));
  body.add(pipe([v(1.3, 1.12, 0.4), v(1.4, 1.2, 0.46), v(1.43, 1.5, 0.5), v(1.43, 1.85, 0.52)], 0.015, m.dark));
  part('battery');
  // Boxes for rocks on one side, hand tools on the other.
  for (const x of [-0.02, 0.33]) {
    box(x, 1.02, -0.42, 0.3, 0.26, 0.36, m.foil);
    box(x, 1.165, -0.42, 0.31, 0.03, 0.37, m.paint);
    box(x, 1.04, -0.23, 0.06, 0.05, 0.02, m.gold);
  }
  for (const x of [-0.12, 0.46]) body.add(strut(v(x, 0.88, 0.52), v(x, 1.2, 0.52), 0.016, m.gold));
  body.add(strut(v(-0.12, 1.2, 0.52), v(0.46, 1.2, 0.52), 0.016, m.gold));
  for (const [i, x] of [-0.02, 0.17, 0.36].entries()) {
    body.add(strut(v(x, 0.9, 0.44), v(x, 1.42, 0.55), 0.012, m.steel), strut(v(x, 1.4, 0.546), v(x, 1.5, 0.567), 0.02, m.dark));
    if (i === 0) box(x, 0.94, 0.45, 0.1, 0.12, 0.05, m.steel);
    if (i === 1) body.add(strut(v(x - 0.05, 0.93, 0.45), v(x + 0.05, 0.93, 0.45), 0.024, m.steel));
    if (i === 2) for (const s of [-0.03, 0.03]) body.add(strut(v(x, 1.0, 0.46), v(x + s, 0.89, 0.44), 0.008, m.steel));
  }
  part('tools');
  box(1.42, 1.25, 0.62, 0.16, 1.5, 0.2, m.steel);
  // The motor slides down the mast and pushes the screw into the ground.
  const drill = new THREE.Group();
  const auger = new THREE.Group();
  auger.add(mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.5, 12), m.steel));
  const thread = Array.from({ length: 145 }, (_, i) => v(Math.cos(i * 0.6) * 0.045, -0.75 + (i / 144) * 1.45, Math.sin(i * 0.6) * 0.045));
  auger.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(thread), 432, 0.012, 5), m.gold));
  const motor = mesh(new THREE.BoxGeometry(0.22, 0.24, 0.24), m.paint, 0.82);
  drill.add(auger, motor, mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 16), m.dark, 0.66));
  drill.position.set(1.6, 1.32, 0.62);
  body.add(drill);
  part('drill');
  // Standing deck with rail, console and steering handle.
  box(-1.2, 0.7, 0, 0.85, 0.08, 1.2, m.steel);
  for (const z of [-0.6, 0.6]) {
    body.add(pipe([v(-0.75, 0.75, z), v(-0.76, 1.6, z), v(-0.86, 1.93, z), v(-1.5, 1.82, z), v(-1.6, 1.6, z), v(-1.6, 0.75, z)], 0.028, m.gold));
    body.add(pipe([v(-0.76, 1.32, z), v(-1.6, 1.32, z)], 0.018, m.gold));
    // Fabric keeps dust off the driver's legs.
    box(-1.18, 1.05, z, 0.78, 0.46, 0.018, m.paint);
  }
  for (const o of board(look, 0.6, 0.32, m.paint.color.getHex(), -1.18, 1.1, 0.612)) body.add(o);
  body.add(strut(v(-0.82, 1.92, -0.6), v(-0.82, 1.92, 0.6), 0.028, m.gold), strut(v(-0.45, 0.9, 0), v(-0.3, 2.14, 0), 0.045, m.steel));
  body.add(strut(v(-0.62, 0.9, 0.2), v(-0.37, 1.55, 0), 0.02, m.steel), strut(v(-0.62, 0.9, -0.2), v(-0.37, 1.55, 0), 0.02, m.steel));
  const dash = buildConsole(m);
  dash.root.position.set(-0.3, 2.2, 0);
  dash.root.scale.setScalar(0.82);
  body.add(dash.root);
  const handle = new THREE.Group();
  handle.add(strut(v(0, 0, 0), v(-0.03, 0.2, 0), 0.014, m.steel), strut(v(-0.03, 0.2, -0.07), v(-0.03, 0.2, 0.07), 0.02, m.dark));
  handle.position.set(-0.75, 1.93, 0.42);
  body.add(handle);
  part('deck');
  // Mast with camera and dish, behind the driver so that the view ahead stays free.
  body.add(strut(v(-1.6, 0.75, -0.62), v(-1.6, 2.75, -0.62), 0.035, m.steel));
  box(-1.6, 2.8, -0.62, 0.2, 0.16, 0.36, m.paint);
  const dish = lathe([[0, 0], [0.18, 0.03], [0.34, 0.12], [0.34, 0.135], [0.18, 0.05], [0, 0.02]], m.paint, 36);
  dish.position.set(-1.8, 3.11, -0.62);
  dish.rotation.z = 2.5;
  body.add(dish);
  part('mast');
  const front = lamps([v(1.5, 0.98, -0.58), v(1.5, 0.98, 0.58), v(1.5, 0.98, -0.36), v(1.5, 0.98, 0.36)], 0.075, m.dark);
  body.add(...front.parts);
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.02, 0.01) });
  for (const z of [-0.55, 0.55]) box(-1.64, 0.72, z, 0.03, 0.06, 0.16, tail);
  part('lamps');
  const one = wheelOf(wheel, 0.36, m);
  const wheels = [1, -1].flatMap((x) => [1, -1].map((z) => {
    const hub = new THREE.Group();
    const spin = one.clone();
    hub.add(spin, guard(wheel, 0.36, m));
    // Two arms and a spring hold every wheel by itself.
    const arms = [limb(0.032, m.steel), limb(0.032, m.steel), limb(0.026, m.paint), limb(0.03, m.dark), limb(0, m.gold, coil(0.052, 0.011, 8))];
    const all = [hub, ...arms.map((a) => a.rod)];
    for (const o of all) o.userData.part = 'wheels';
    root.add(...all);
    return { hub, spin, arms, x: (x * wheelbase) / 2, z: (z * track) / 2 };
  }));
  const rider = suit.clone();
  rider.position.set(-1.22, 0.74, 0);
  rider.rotation.y = Math.PI / 2;
  body.add(rider);
  part('driver');
  fuse(body);
  let sunk = 0;
  return {
    root,
    hole: [1.6, 0.62],
    pose(r, spec, riding, _ground, work) {
      place(root, r);
      rider.visible = riding;
      body.position.y = r.lift + (work?.on ? Math.sin(work.clock * 80) * 0.004 : 0);
      sunk += ((work ? 0.56 + r.lift + work.depth : 0) - sunk) * 0.12;
      drill.position.y = 1.32 - sunk;
      if (work?.on) auger.rotation.y = -work.clock * 16;
      front.light(r.lights);
      dash.draw(r, spec);
      handle.rotation.set(r.steer * 0.9, 0, -Math.sign(r.v) * Math.min(0.35, Math.abs(r.v) * 0.09));
      tail.color.r = r.lights ? 2.5 : 0.5;
      wheels.forEach((w, i) => {
        // Crawling, the wheels lift one after another and reach ahead.
        const beat = r.mode === 'step' ? Math.max(0, Math.sin(r.gait * 2.4 - (i * Math.PI) / 2)) ** 3 * Math.min(1, Math.abs(r.v)) : 0;
        w.hub.position.set(w.x + beat * 0.12 * Math.sign(r.v), wheel + beat * 0.2, w.z);
        w.hub.rotation.y = heading(r, w.x, w.z);
        w.spin.rotation.z = -r.rolled[w.z > 0 ? 1 : 0];
        const side = Math.sign(w.z);
        const [fore, y] = [Math.sign(w.x), w.hub.position.y];
        const end = v(w.hub.position.x, y - 0.05, side * 0.96);
        w.arms[0].set(end, v(w.x - 0.3, 0.7 + r.lift, side * 0.6));
        w.arms[1].set(end, v(w.x + 0.25, 0.7 + r.lift, side * 0.6));
        w.arms[2].set(v(w.hub.position.x, y + 0.12, side * 0.96), v(w.x, 0.84 + r.lift, side * 0.62));
        const foot = v(w.hub.position.x - fore * 0.05, y, side * 0.9);
        const head = v(fore * 1.08, 1.12 + r.lift, side * 0.6);
        w.arms[3].set(foot, head);
        w.arms[4].set(foot.lerp(head, 0.25), head);
      });
    },
  };
}

/**
 * Six-legged robot after JPL's ATHLETE. Every leg finds the ground by itself, so the deck stays almost level.
 * It rolls on its wheels, or locks them and walks on three legs at a time.
 */
export function buildStrider(plain: Mats, look: Livery = BUILT): RoverModel {
  const m = repainted(plain, look);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const part = sections(body);
  const box = boxes(body);
  body.add(mesh(new THREE.CylinderGeometry(0.86, 0.8, 0.2, 6), m.paint), mesh(new THREE.CylinderGeometry(0.7, 0.55, 0.14, 6), m.foil, -0.16));
  body.add(mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.02, 6), m.dark, 0.11));
  for (let i = 0; i < 6; i++) {
    // A low rail around the load, and a motor housing where each leg begins.
    const [a, b] = [i, i + 1].map((k) => v(Math.sin((k * Math.PI) / 3) * 0.8, 0.2, Math.cos((k * Math.PI) / 3) * 0.8));
    body.add(strut(a, b, 0.016, m.gold), strut(a.clone().setY(0.08), a, 0.014, m.gold));
    const out = ((i * 60 + 30) * Math.PI) / 180;
    const hip = mesh(new RoundedBoxGeometry(0.22, 0.24, 0.3, 2, 0.03), m.dark);
    hip.position.set(Math.cos(out) * 0.74, 0, Math.sin(out) * 0.74);
    hip.rotation.y = -out;
    body.add(hip);
  }
  part('deck');
  box(-0.12, 0.27, 0, 0.62, 0.3, 0.72, m.paint);
  for (const z of [-0.24, 0, 0.24]) box(-0.12, 0.27, z, 0.64, 0.31, 0.03, m.dark);
  for (const o of board(look, 0.54, 0.24, m.paint.color.getHex(), -0.12, 0.27, 0.364)) body.add(o);
  for (let i = 0; i < 7; i++) box(-0.445, 0.27, -0.27 + i * 0.09, 0.05, 0.22, 0.012, m.steel);
  body.add(pipe([v(0.18, 0.2, 0.15), v(0.3, 0.16, 0.12), v(0.38, 0.3, 0.05), v(0.38, 0.8, 0.03)], 0.012, m.dark));
  box(-0.12, 0.45, 0, 0.7, 0.03, 0.8, m.cells);
  part('battery');
  body.add(strut(v(0.42, 0.1, 0), v(0.42, 0.95, 0), 0.04, m.steel));
  const head = new THREE.Group();
  head.add(mesh(new THREE.BoxGeometry(0.2, 0.18, 0.46), m.paint));
  for (const z of [-0.14, 0.14]) {
    const eye = mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.08, 20).rotateZ(-Math.PI / 2), m.dark);
    eye.position.set(0.12, 0, z);
    const lens = mesh(new THREE.SphereGeometry(0.042, 16, 10), m.glass);
    lens.position.set(0.15, 0, z);
    head.add(eye, lens);
  }
  head.position.set(0.42, 1.02, 0);
  body.add(head, strut(v(-0.5, 0.1, 0.4), v(-0.5, 1.15, 0.4), 0.012, m.steel));
  part('mast');
  const front = lamps([v(0.76, 0.02, -0.26), v(0.76, 0.02, 0.26)], 0.075, m.dark);
  body.add(...front.parts);
  part('lamps');
  // A small drill under the front edge of the deck.
  const bit = new THREE.Group();
  bit.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 10), m.steel), mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 16), m.gold, 0.42));
  const turns = Array.from({ length: 80 }, (_, i) => v(Math.cos(i * 0.6) * 0.034, -0.45 + (i / 79) * 0.7, Math.sin(i * 0.6) * 0.034));
  bit.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(turns), 240, 0.009, 5), m.gold));
  bit.position.set(0.95, 0.12, 0);
  body.add(bit);
  part('drill');
  fuse(body);
  let sunk = 0;
  const THIGH = 0.82;
  const SHIN = 0.84;
  const REST = STRIDER.track / 2;
  const one = wheelOf(STRIDER.wheel, 0.2, m);
  const legs = Array.from({ length: 6 }, (_, i) => {
    const a = ((i * 60 + 30) * Math.PI) / 180;
    const out = v(Math.cos(a), 0, Math.sin(a));
    // Round motors with their axle across the leg, and arms that are thick at the motor and slim at the far end.
    const motor = (r: number, wide: number) => {
      const g = new THREE.Group();
      const turn = (o: THREE.Mesh) => { o.rotation.set(Math.PI / 2, 0, 0); return o; };
      g.add(turn(mesh(new THREE.CylinderGeometry(r, r, wide, 28), m.steel)), turn(mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, wide + 0.05, 28), m.gold)), turn(mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.06, wide * 0.4, 28), m.dark)));
      g.rotation.y = -a;
      fuse(g);
      return g;
    };
    const joint = motor(0.12, 0.2);
    const knee = motor(0.1, 0.18);
    const thigh = limb(0, m.paint, new THREE.CylinderGeometry(0.058, 0.082, 1, 16));
    const shin = limb(0, m.paint, new THREE.CylinderGeometry(0.044, 0.068, 1, 16));
    const piston = limb(0.028, m.steel);
    const hub = new THREE.Group();
    const spin = one.clone();
    hub.add(spin);
    for (const o of [joint, knee, thigh.rod, shin.rod, piston.rod]) o.userData.part = 'legs';
    hub.userData.part = 'wheels';
    root.add(joint, knee, thigh.rod, shin.rod, piston.rod, hub);
    return { out, joint, knee, thigh, shin, piston, hub, spin, odd: i % 2 };
  });
  return {
    root,
    hole: [0.95, 0],
    pose(r, _spec, _riding, ground, work) {
      place(root, r);
      sunk += ((work ? 0.72 + r.lift + work.depth * 0.5 : 0) - sunk) * 0.12;
      bit.position.y = 0.12 - sunk;
      if (work?.on) bit.rotation.y = -work.clock * 16;
      if (!r.tipped) root.rotation.set(0, -r.yaw, 0);
      const [cos, sin] = [Math.cos(r.yaw), Math.sin(r.yaw)];
      const walks = r.mode === 'step';
      const pace = Math.min(1, (Math.abs(r.v) + Math.abs(r.rate)) * 2.5);
      body.position.y = 1.05 + r.lift + (walks ? Math.abs(Math.sin(r.gait * 2 * Math.PI)) * 0.04 * pace : 0);
      body.rotation.set(r.tipped ? 0 : r.roll * 0.35, 0, r.tipped ? 0 : r.pitch * 0.35);
      body.updateMatrix();
      front.light(r.lights);
      head.rotation.y = -r.steer * 1.2;
      for (const l of legs) {
        let [x, z] = [l.out.x * REST, l.out.z * REST];
        let up = 0;
        if (walks) {
          // Three feet push back on the ground while the other three swing forward through the air.
          const phase = (r.gait + l.odd * 0.5) % 1;
          const swing = phase < 0.5;
          const reach = (swing ? phase * 4 - 1 : 3 - phase * 4) * 0.25 * pace;
          const [gx, gz] = [r.v - r.rate * z, r.rate * x];
          const g = Math.max(1e-3, Math.hypot(gx, gz));
          x += (gx / g) * reach;
          z += (gz / g) * reach;
          up = swing ? Math.sin(phase * 2 * Math.PI) * 0.32 * pace : 0;
        }
        const floor = r.tipped ? 0 : THREE.MathUtils.clamp(ground.height(r.x + x * cos - z * sin, r.z + x * sin + z * cos) - r.y, -0.6, 0.6);
        l.hub.position.set(x, floor + STRIDER.wheel + up, z);
        l.hub.rotation.y = walks ? 0 : heading(r, l.out.x, l.out.z);
        if (!walks) l.spin.rotation.z = -r.rolled[z > 0 ? 1 : 0];
        const hip = l.out.clone().multiplyScalar(0.8).applyMatrix4(body.matrix);
        // The wheel hangs on the outer side of its leg.
        const foot = l.hub.position.clone().addScaledVector(l.out, -0.16);
        const way = foot.clone().sub(hip);
        const d = Math.min(way.length(), THIGH + SHIN - 0.01);
        way.normalize();
        const along = (THIGH ** 2 - SHIN ** 2 + d * d) / (2 * d);
        const bend = l.out.clone().addScaledVector(UP, 0.7);
        bend.addScaledVector(way, -bend.dot(way)).normalize();
        l.joint.position.copy(hip);
        l.knee.position.copy(hip).addScaledVector(way, along).addScaledVector(bend, Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2)));
        l.thigh.set(hip, l.knee.position);
        l.shin.set(l.knee.position, foot);
        l.piston.set(hip.clone().add(v(0, -0.1, 0)), l.knee.position.clone().lerp(foot, 0.35));
      }
    },
  };
}

/** A new shape from some corners of another one, moved into other axes. */
function pick(from: THREE.BufferGeometry, corners: number[], move: THREE.Matrix4): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(from.attributes)) {
    const to = new Float32Array(corners.length * a.itemSize);
    corners.forEach((i, k) => { for (let c = 0; c < a.itemSize; c++) to[k * a.itemSize + c] = a.getComponent(i, c); });
    g.setAttribute(name, new THREE.BufferAttribute(to, a.itemSize));
  }
  return g.applyMatrix4(move);
}
/**
 * Gives every wheel of NASA's Perseverance a group of its own, turning about its axle. In the file the hubs are
 * one mesh, and the tyres are part of the body.
 */
export function splitWheels(model: THREE.Object3D): Array<{ hub: THREE.Group; x: number; z: number }> {
  model.updateMatrixWorld(true);
  const all = model.getObjectByName('Wheels_objs') as THREE.Mesh;
  const flat = all.geometry.index ? all.geometry.toNonIndexed() : all.geometry;
  const p = flat.getAttribute('position');
  const lists = Array.from({ length: 6 }, () => [] as number[]);
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i) + p.getX(i + 1) + p.getX(i + 2);
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    lists[(x > 0 ? 3 : 0) + (z > 0.45 ? 2 : z < -0.45 ? 0 : 1)].push(i, i + 1, i + 2);
  }
  const add = (hub: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[]) => {
    const piece = new THREE.Mesh(g, m);
    piece.castShadow = piece.receiveShadow = true;
    hub.add(piece);
  };
  const wheels = lists.map((list) => {
    const g = pick(flat, list, new THREE.Matrix4());
    g.computeBoundingBox();
    const mid = g.boundingBox!.getCenter(v(0, 0, 0));
    const hub = new THREE.Group();
    const spin = new THREE.Group();
    hub.position.copy(mid);
    hub.add(spin);
    add(spin, g.translate(-mid.x, -mid.y, -mid.z), all.material);
    return { hub, spin, mid, x: mid.x, z: mid.z };
  });
  model.getObjectByName('Body')!.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.geometry.index) return;
    const g = o.geometry as THREE.BufferGeometry;
    const move = all.matrixWorld.clone().invert().multiply(o.matrixWorld);
    const at = g.getAttribute('position');
    const c = v(0, 0, 0);
    // Which wheel's cylinder a corner lies in, or -1.
    const owner = Int8Array.from({ length: at.count }, (_, i) => {
      c.fromBufferAttribute(at, i).applyMatrix4(move);
      return wheels.findIndex(({ mid }) => Math.abs(c.x - mid.x) < 0.18 && Math.hypot(c.y - mid.y, c.z - mid.z) < 0.275);
    });
    const tyres = wheels.map(() => [] as number[]);
    const rest: number[] = [];
    const index = g.index!;
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const w = owner[tri[0]];
      (w >= 0 && owner[tri[1]] === w && owner[tri[2]] === w ? tyres[w] : rest).push(...tri);
    }
    if (rest.length === index.count) return;
    wheels.forEach(({ spin, mid }, i) => {
      if (tyres[i].length) add(spin, pick(g, tyres[i], move).translate(-mid.x, -mid.y, -mid.z), o.material);
    });
    g.setIndex(rest);
  });
  all.add(...wheels.map((w) => w.hub));
  all.geometry = new THREE.BufferGeometry();
  return wheels;
}

/** Joints of the robot arm from the shoulder to the turret, as the loader names them. */
const ARM = ['arm003', 'arm002', 'arm', 'arm004', 'turret_obj'];
/** Second in NASA's own animation at which the arm reaches out ahead, and where it starts to move. */
const [REACH_FROM, REACH_TO] = [3.6, 6.4];

/**
 * Moves the arm of the model: NASA's animation carries it out in front, then shoulder and elbow
 * lower the turret to the ground. `move` takes 0 (stowed) to 1 (drilling); the turret then stands on `hole`.
 */
function rigArm(model: THREE.Object3D, clips: THREE.AnimationClip[]): { move: (k: number, shake: number) => void; hole: [number, number] } {
  const joints = ARM.map((name) => {
    const track = clips.flatMap((c) => c.tracks).find((t) => t.name === `${name}.quaternion`)!;
    return { node: model.getObjectByName(name)!, at: (track as unknown as { createInterpolant: () => THREE.Interpolant }).createInterpolant() };
  });
  const reach = (t: number) => { for (const j of joints) j.node.quaternion.fromArray(j.at.evaluate(t) as unknown as number[]); };
  reach(REACH_TO);
  model.updateMatrixWorld(true);
  const [, shoulder, elbow, wrist] = joints.map((j) => j.node);
  const where = (o: THREE.Object3D) => o.getWorldPosition(v(0, 0, 0));
  // Turns a joint about the axis that points to the rover's side.
  const across = v(0, 0, 1);
  const turn = (o: THREE.Object3D, angle: number) => {
    const parent = o.parent!.getWorldQuaternion(new THREE.Quaternion());
    const axis = across.clone().applyQuaternion(parent.invert());
    o.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
    model.updateMatrixWorld(true);
  };
  const goal = where(wrist);
  goal.y = 0.4;
  goal.x -= 0.1;
  const box = new THREE.Box3();
  // The first round shows how far the turret hangs above the ground, the second one closes the gap.
  for (let round = 0; round < 2; round++) {
    reach(REACH_TO);
    model.updateMatrixWorld(true);
    let bent = 0;
    for (let i = 0; i < 60; i++) {
      for (const o of [elbow, shoulder]) {
        const p = where(o);
        const w = where(wrist);
        const a = Math.atan2(goal.y - p.y, goal.x - p.x) - Math.atan2(w.y - p.y, w.x - p.x);
        const step = Math.atan2(Math.sin(a), Math.cos(a));
        turn(o, step);
        bent += step;
      }
    }
    // The wrist takes back what the other joints turned, and points the drill down.
    turn(wrist, -bent - Math.PI / 2);
    box.setFromObject(joints[4].node, true);
    goal.y -= box.min.y + 0.02;
  }
  const foot = box.getCenter(v(0, 0, 0));
  const down = joints.map((j) => j.node.quaternion.clone());
  reach(0);
  const move = (k: number, shake: number) => {
    reach(REACH_FROM + (REACH_TO - REACH_FROM) * Math.min(1, k * 2));
    const low = THREE.MathUtils.smoothstep(k, 0.5, 1);
    joints.forEach((j, i) => j.node.quaternion.slerp(down[i], low));
    if (shake) joints[3].node.rotateZ(shake);
  };
  return { move, hole: [foot.x, foot.z] };
}

/** NASA's model of Perseverance, turned to face +x. */
export function dressPerseverance(model: THREE.Object3D, clips: THREE.AnimationClip[]): RoverModel {
  const root = new THREE.Group();
  model.rotation.y = Math.PI / 2;
  // Real see-through glass makes the whole scene render twice, so the lenses become dark polished glass.
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.12, metalness: 0.4 });
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = true;
    if (o.material instanceof THREE.MeshPhysicalMaterial && o.material.transmission > 0) o.material = glass;
  });
  const wheels = splitWheels(model);
  root.add(model);
  const arm = rigArm(model, clips);
  let out = 0;
  return {
    root,
    hole: arm.hole,
    pose(r, _spec, _riding, _ground, work) {
      place(root, r);
      const before = out;
      out = THREE.MathUtils.clamp(out + (work ? 0.012 : -0.012), 0, 1);
      if (out > 0 || before > 0) arm.move(out, work?.on && out === 1 ? Math.sin(work.clock * 90) * 0.004 : 0);
      for (const w of wheels) {
        // The model looks along its own z; its left side is +x. The middle wheels do not steer.
        w.hub.rotation.y = Math.abs(w.z) > 0.4 ? heading(r, w.z, -w.x) : 0;
        w.hub.children[0].rotation.x = r.rolled[w.x > 0 ? 0 : 1];
      }
    },
  };
}
