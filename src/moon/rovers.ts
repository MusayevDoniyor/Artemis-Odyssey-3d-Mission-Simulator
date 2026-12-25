import * as THREE from 'three';
import { bell, mesh, ring, sections, strut, type Mats } from '../flight/craft';
import type { Ground } from '../sim/lunar/ground';
import { CREW_ROVER, STRIDER, type Rover, type RoverSpec } from '../sim/world/rover';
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
function limb(r: number, m: THREE.Material): { rod: THREE.Mesh; set: (a: THREE.Vector3, b: THREE.Vector3) => void } {
  const rod = mesh(new THREE.CylinderGeometry(r, r, 1, 12), m);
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
/** Metal wheel with cleats and curved spokes, rolling about z. */
function wheelOf(radius: number, wide: number, m: Mats): THREE.Group {
  const spin = new THREE.Group();
  spin.add(mesh(new THREE.CylinderGeometry(radius, radius, wide, 40, 1, true).rotateX(Math.PI / 2), m.nozzle));
  for (const side of [-1, 1]) {
    const edge = ring(radius * 0.98, 0, m.steel, 0.018);
    edge.rotation.x = 0;
    edge.position.z = (side * wide) / 2;
    spin.add(edge);
  }
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const cleat = mesh(new THREE.BoxGeometry(0.03, 0.05, wide), m.steel);
    cleat.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    cleat.rotation.z = a + Math.PI / 2;
    spin.add(cleat);
    if (i % 2) spin.add(strut(v(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0), v(Math.cos(a + 0.4) * radius, Math.sin(a + 0.4) * radius, 0), 0.012, m.steel));
  }
  spin.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, wide * 0.95, 16).rotateX(Math.PI / 2), m.gold));
  return spin;
}
const boxes = (into: THREE.Object3D) => (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
  const o = mesh(new THREE.BoxGeometry(w, h, d), mat, y);
  o.position.x = x;
  o.position.z = z;
  into.add(o);
  return o;
};

/**
 * Crew rover, forward along +x. Built here in the manner of the proposed Lunar Terrain Vehicles:
 * a flat bed on four large metal wheels, tools in front, the crew standing at the back.
 */
export function buildCrewRover(m: Mats, suit: THREE.Object3D): RoverModel {
  const root = new THREE.Group();
  /** Everything the wheels carry; it goes up and down on them. */
  const body = new THREE.Group();
  root.add(body);
  const part = sections(body);
  const { wheelbase, track, wheel } = CREW_ROVER;
  const box = boxes(body);
  box(0, 0.78, 0, 3, 0.16, 1.5, m.dark);
  box(0.05, 0.89, 0, 2.7, 0.06, 1.36, m.steel);
  part('frame');
  // Battery and drill on the front half.
  box(0.95, 1.12, -0.32, 0.75, 0.42, 0.6, m.paint);
  box(0.95, 1.12, 0.36, 0.75, 0.42, 0.6, m.foil);
  part('battery');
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
  box(-1.2, 0.7, 0, 0.85, 0.08, 1.3, m.steel);
  for (const z of [-0.6, 0.6]) {
    body.add(strut(v(-0.75, 0.75, z), v(-0.8, 1.95, z), 0.03, m.gold), strut(v(-0.8, 1.95, z), v(-1.6, 1.8, z), 0.03, m.gold), strut(v(-1.6, 1.8, z), v(-1.6, 0.75, z), 0.03, m.gold));
  }
  body.add(strut(v(-0.8, 1.95, -0.6), v(-0.8, 1.95, 0.6), 0.03, m.gold), strut(v(-0.45, 0.9, 0), v(-0.3, 2.14, 0), 0.05, m.steel));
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
  const dish = bell(0.32, 0.03, 0.14, m.paint);
  dish.position.set(-1.8, 3.11, -0.62);
  dish.rotation.z = 2.5;
  body.add(dish);
  part('mast');
  const front = lamps([v(1.5, 0.98, -0.58), v(1.5, 0.98, 0.58), v(1.5, 0.98, -0.36), v(1.5, 0.98, 0.36)], 0.075, m.dark);
  body.add(...front.parts);
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.02, 0.01) });
  for (const z of [-0.55, 0.55]) box(-1.64, 0.72, z, 0.03, 0.06, 0.16, tail);
  part('lamps');
  const wheels = [1, -1].flatMap((x) => [1, -1].map((z) => {
    const hub = new THREE.Group();
    const spin = wheelOf(wheel, 0.36, m);
    hub.add(spin);
    const arms = [limb(0.05, m.paint), limb(0.035, m.steel)];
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
        const end = v(w.hub.position.x, w.hub.position.y, w.z * 0.82);
        w.arms[0].set(end, v(w.x * 0.45, 0.76 + r.lift, w.z * 0.6));
        w.arms[1].set(end, v(w.x * 0.95, 0.84 + r.lift, w.z * 0.62));
      });
    },
  };
}

/**
 * Six-legged robot after JPL's ATHLETE. Every leg finds the ground by itself, so the deck stays almost level.
 * It rolls on its wheels, or locks them and walks on three legs at a time.
 */
export function buildStrider(m: Mats): RoverModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const part = sections(body);
  const box = boxes(body);
  body.add(mesh(new THREE.CylinderGeometry(0.86, 0.8, 0.2, 6), m.paint), mesh(new THREE.CylinderGeometry(0.7, 0.55, 0.14, 6), m.foil, -0.16), ring(0.8, 0.13, m.gold, 0.022));
  part('deck');
  box(-0.12, 0.27, 0, 0.62, 0.32, 0.72, m.foil);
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
  let sunk = 0;
  const THIGH = 0.82;
  const SHIN = 0.84;
  const REST = STRIDER.track / 2;
  const legs = Array.from({ length: 6 }, (_, i) => {
    const a = ((i * 60 + 30) * Math.PI) / 180;
    const out = v(Math.cos(a), 0, Math.sin(a));
    const joint = mesh(new THREE.SphereGeometry(0.12, 20, 14), m.steel);
    const knee = mesh(new THREE.SphereGeometry(0.1, 20, 14), m.gold);
    const thigh = limb(0.07, m.paint);
    const shin = limb(0.055, m.paint);
    const piston = limb(0.028, m.steel);
    const hub = new THREE.Group();
    const spin = wheelOf(STRIDER.wheel, 0.2, m);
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

/** Cuts a mesh that holds all six wheels into one group per wheel, turning about its own middle. */
function splitWheels(all: THREE.Mesh): Array<{ hub: THREE.Group; x: number; z: number }> {
  const flat = all.geometry.index ? all.geometry.toNonIndexed() : all.geometry;
  const p = flat.getAttribute('position');
  const lists = Array.from({ length: 6 }, () => [] as number[]);
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i) + p.getX(i + 1) + p.getX(i + 2);
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    lists[(x > 0 ? 3 : 0) + (z > 0.45 ? 2 : z < -0.45 ? 0 : 1)].push(i, i + 1, i + 2);
  }
  const wheels = lists.map((list) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(flat.attributes)) {
      const to = new Float32Array(list.length * a.itemSize);
      list.forEach((from, k) => { for (let c = 0; c < a.itemSize; c++) to[k * a.itemSize + c] = a.getComponent(from, c); });
      g.setAttribute(name, new THREE.BufferAttribute(to, a.itemSize));
    }
    g.computeBoundingBox();
    const mid = g.boundingBox!.getCenter(v(0, 0, 0));
    g.translate(-mid.x, -mid.y, -mid.z);
    const wheel = new THREE.Mesh(g, all.material);
    wheel.castShadow = wheel.receiveShadow = true;
    const hub = new THREE.Group();
    hub.position.copy(mid);
    hub.add(wheel);
    return { hub, x: mid.x, z: mid.z };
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
  const wheels = splitWheels(model.getObjectByName('Wheels_objs') as THREE.Mesh);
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
