import * as THREE from 'three';
import { bell, disc, fuse, lathe, makePlume, mesh, ring, sections, strut, tube, type Mats, type Plume } from '../flight/craft';
import type { Fuel, RocketSpec, Stage } from '../sim/rocket/spec';
import { BUILT, type Livery } from './livery';
import { coat, label, pattern, type Skin } from './paint';

export interface RocketModel {
  root: THREE.Group;
  height: number;
  straps: THREE.Group[];
  stages: THREE.Group[];
  cap: THREE.Group;
  /** Cover or tower that leaves once the air is thin. */
  shed: THREE.Group;
  strapPlumes: Plume[];
  plumes: Plume[][];
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const FLAME: Record<Fuel, [number, number]> = {
  kerosene: [0xffe2b0, 0xff7a1c], hydrogen: [0xdfe9ff, 0x6f8dff], methane: [0xf0dcff, 0x7a6cff], solid: [0xfff0c4, 0xff7a1c],
};
/** Share of the tank space taken by fuel; the rest is oxygen. */
const FUEL_SHARE: Record<Fuel, number> = { kerosene: 0.38, methane: 0.44, hydrogen: 0.72, solid: 1 };

function paintOf(m: Mats, color: number, finish: Livery['finish'] = 'original'): THREE.MeshStandardMaterial {
  const p = m.white.clone();
  p.color.setHex(color);
  if (color === 0xc2682c) p.roughness = 0.94;
  if (color === 0xaab0b6) Object.assign(p, { metalness: 0.85, roughness: 0.34 });
  return coat(p, -1, finish);
}
/** Where engines sit under a stage of radius `r`. */
function places(n: number, bellR: number, r: number): Array<[number, number]> {
  const circle = (k: number, rad: number, turn = 0): Array<[number, number]> => Array.from({ length: k }, (_, i) => {
    const a = (i / k) * Math.PI * 2 + turn;
    return [Math.cos(a) * rad, Math.sin(a) * rad];
  });
  const edge = Math.max(bellR * 1.08, r - bellR * 0.95);
  if (n === 1) return [[0, 0]];
  if (n < 5) return circle(n, Math.min(edge, bellR * 1.75), Math.PI / 4);
  if (n < 12) return [[0, 0], ...circle(n - 1, Math.min(edge, Math.max(bellR * 2.15, r * 0.62)), Math.PI / 4)];
  return [...circle(3, bellR * 1.25), ...circle(10, bellR * 3.5), ...circle(n - 13, bellR * 5.9)];
}
/** Closed tank with rounded ends. */
function tank(r: number, y0: number, y1: number, m: THREE.Material): THREE.Mesh {
  const dome = Math.min(r * 0.62, (y1 - y0) * 0.45);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 10; i++) pts.push([Math.sin((i / 10) * (Math.PI / 2)) * r, y0 + dome * (1 - Math.cos((i / 10) * (Math.PI / 2)))]);
  for (let i = 10; i >= 0; i--) pts.push([Math.sin((i / 10) * (Math.PI / 2)) * r, y1 - dome * (1 - Math.cos((i / 10) * (Math.PI / 2)))]);
  return lathe(pts, m, 64);
}

function buildStage(m: Mats, s: Stage, index: number, skin: THREE.MeshStandardMaterial, next: { d: number; bell: number } | null, plumes: Plume[]) {
  const g = new THREE.Group();
  const part = sections(g);
  const id = (name: string) => part(`s${index}-${name}`);
  const r = s.d / 2;
  const deep = s.bell * 2.3;
  for (const [x, z] of places(s.engines, s.bell, r)) {
    const e = bell(s.bell, s.bell * 0.26, deep, m.nozzle);
    e.position.set(x, 0, z);
    g.add(e, strut(v(x, deep * 1.2, z), v(x * 0.8, deep * 1.2 + r * 0.25, z * 0.8), s.bell * 0.28, m.steel));
  }
  id('engines');
  const many = s.engines > 9;
  for (const [x, z] of many ? [[0, 0]] : places(s.engines, s.bell, r)) {
    const size = many ? r * 0.9 : s.bell * 0.95;
    const p = makePlume(size, size * (index === 0 ? 24 : 16), ...FLAME[s.fuel]);
    p.mesh.position.set(x, 0, z);
    p.mesh.userData.part = `s${index}-engines`;
    g.add(p.mesh);
    plumes.push(p);
  }
  id('engines');
  const a = deep * 0.85;
  const b = a + Math.min(r * 0.8, s.h * 0.12);
  g.add(tube(r, r, a, b, m.dark), disc(r, a, m.dark, false), ring(r + 0.01, b, m.steel, 0.05));
  id('frame');
  const top = s.h;
  const mid = b + (top - b) * FUEL_SHARE[s.fuel];
  const band = Math.min(r * 0.35, (top - b) * 0.06);
  const inset = r * 0.985;
  const low = tube(r, r, b, mid - band, skin);
  g.add(low, tank(inset, b, mid - band * 0.4, m.steel));
  for (let y = b + r; y < mid - band; y += Math.max(r * 1.4, 3)) g.add(ring(r + 0.005, y, skin, 0.03));
  id('fuel');
  g.add(tube(r * 1.004, r * 1.004, mid - band, mid + band, m.intertank === skin ? m.dark : m.paint));
  id('middle');
  const high = tube(r, r, mid + band, top, skin);
  g.add(high, tank(inset, mid + band * 0.4, top, m.foil));
  for (let y = mid + band + r * 0.8; y < top - r * 0.3; y += Math.max(r * 1.4, 3)) g.add(ring(r + 0.005, y, skin, 0.03));
  id('oxygen');
  if (next) {
    const up = next.bell * 2.3 * 0.86 + 0.02;
    g.add(tube(r * 1.004, next.d / 2 + 0.01, top, top + up, m.dark), ring(next.d / 2 + 0.02, top + up, m.steel, 0.05));
    id('join');
  }
  const color = skin.color.getHex();
  const walls: Skin[] = [{ on: low, r, y0: b, y1: mid - band, color }, { on: high, r, y0: mid + band, y1: top, color }];
  return { group: g, frame: [a, b], top, walls };
}

const add = (on: THREE.Object3D, part: string, ...o: THREE.Object3D[]) => {
  for (const x of o) x.userData.part = part;
  on.add(...o);
};
/** `n` copies of a thing that stands on the +x side, spread around the stage. */
const around = (n: number, make: () => THREE.Object3D, part: string, on: THREE.Object3D, turn = 0) => {
  for (let i = 0; i < n; i++) {
    const h = new THREE.Group();
    h.rotation.y = (i / n) * Math.PI * 2 + turn;
    h.add(make());
    add(on, part, h);
  }
};
const box = (w: number, h: number, d: number, x: number, y: number, mat: THREE.Material) => {
  const o = mesh(new THREE.BoxGeometry(w, h, d), mat, y);
  o.position.x = x;
  return o;
};
/** Folded landing leg, `long` metres. */
const leg = (r: number, long: number, mat: THREE.Material) => {
  const o = lathe([[0.5, 0], [0.42, long * 0.53], [0.12, long]], mat, 12);
  o.scale.z = 1.5;
  o.scale.x = 0.35;
  o.position.set(r + 0.06, 1, 0);
  return o;
};
/** What brings a Falcon stage home: folded grid fins at height `y`, and legs. */
function homing(m: Mats, on: THREE.Object3D, r: number, y: number, part: string) {
  around(4, () => {
    const fin = box(1.5, 0.18, 1.9, r + 0.16, y, m.steel);
    fin.rotation.z = Math.PI / 2 - 0.12;
    return fin;
  }, `${part}-fins`, on, Math.PI / 4);
  around(4, () => leg(r, 9.4, m.dark), `${part}-legs`, on);
}

/** The parts people know a rocket by. */
function dress(m: Mats, spec: RocketSpec, stages: Array<{ group: THREE.Group; top: number; frame: number[] }>) {
  const first = stages[0].group;
  const r = spec.stages[0].d / 2;
  if (spec.id === 'saturn') {
    around(4, () => mesh(new THREE.ConeGeometry(1.6, 6.5, 4), m.paint, 5.6).translateX(r + 0.2), 's0-fins', first, Math.PI / 4);
    // Black roll marks, painted in quarters.
    const mark = (y0: number, y1: number, rr: number, on: THREE.Group, part: string) => {
      for (let i = 0; i < 4; i++) add(on, part, mesh(new THREE.CylinderGeometry(rr + 0.02, rr + 0.02, y1 - y0, 16, 1, true, (i / 4) * Math.PI * 2, Math.PI / 4), m.dark, (y0 + y1) / 2));
    };
    mark(16.5, 20.5, r, first, 's0-fuel');
    mark(stages[0].top - 4, stages[0].top, r, first, 's0-oxygen');
  }
  if (spec.id === 'falcon' || spec.id === 'heavy') homing(m, first, r, stages[0].top + 1.2, 's0');
  if (spec.id === 'glenn') {
    around(4, () => {
      const fin = mesh(new THREE.CylinderGeometry(0.9, 1.7, 3.6, 4), m.paint, stages[0].top - 3);
      fin.scale.z = 0.14;
      fin.rotation.z = -Math.PI / 2;
      fin.position.x = r + 1.8;
      return fin;
    }, 's0-fins', first, Math.PI / 4);
    around(2, () => {
      const side = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(3.4, 0), new THREE.Vector2(3.4, 2.5), new THREE.Vector2(0, 13)]);
      const wing = mesh(new THREE.ExtrudeGeometry(side, { depth: 0.35, bevelEnabled: false }), m.paint, 3);
      wing.position.set(r - 0.05, 3, -0.17);
      return wing;
    }, 's0-strakes', first);
    around(6, () => leg(r, 11, m.dark), 's0-legs', first, Math.PI / 6);
  }
  if (spec.id === 'starship') {
    around(4, () => box(1.2, 0.25, 2.6, r + 0.6, stages[0].top - 3, m.steel), 's0-fins', first, Math.PI / 4);
    const ship = stages[1].group;
    const tiles = mesh(new THREE.CylinderGeometry(r + 0.03, r + 0.03, stages[1].top - 2, 48, 1, true, 0, Math.PI), m.dark, stages[1].top / 2 + 1);
    add(ship, 's1-tiles', tiles);
    for (const z of [-1, 1]) {
      const flap = box(0.35, 9, 3.4, 0, 7, m.dark);
      flap.position.z = z * (r + 1.5);
      add(ship, 's1-flaps', flap);
    }
  }
  if (spec.id === 'soyuz') {
    const o = new THREE.Group();
    const [y0, y1, k] = [stages[0].top, stages[0].top + 1.6, spec.stages[1].d / 2];
    for (let i = 0; i < 12; i++) {
      const p = (i / 12) * Math.PI * 2;
      const q = ((i + (i % 2 ? 1 : -1)) / 12) * Math.PI * 2;
      o.add(strut(v(Math.cos(p) * k, y0, Math.sin(p) * k), v(Math.cos(q) * k, y1, Math.sin(q) * k), 0.05, m.steel));
    }
    add(first, 's0-join', o);
  }
}

function buildStrap(m: Mats, spec: RocketSpec, skin: THREE.Material, plumes: Plume[]) {
  const s = spec.straps!;
  const g = new THREE.Group();
  const part = sections(g);
  const r = s.d / 2;
  const deep = s.bell * 2.3;
  for (const [x, z] of places(s.engines, s.bell, r)) {
    const n = bell(s.bell, s.bell * 0.35, deep, m.nozzle);
    n.position.set(x, 0, z);
    g.add(n);
  }
  part('b-nozzle');
  const p = makePlume(s.engines > 1 ? r * 0.7 : s.bell * 1.3, r * 38, ...FLAME[s.fuel]);
  g.add(p.mesh);
  plumes.push(p);
  part('b-nozzle');
  const a = deep * 0.8;
  g.add(disc(r, a, m.dark, false));
  if (spec.id === 'soyuz') g.add(lathe([[r, a], [r, a + 3], [r * 0.72, s.h * 0.55], [r * 0.25, s.h * 0.95], [0, s.h]], skin));
  else {
    g.add(tube(r, r, a, s.h - r * 3, skin));
    const n = Math.max(3, Math.round(s.h / (r * 5)));
    for (let i = 1; i < n; i++) g.add(ring(r + 0.01, a + ((s.h - r * 3 - a) * i) / n, s.fuel === 'solid' ? m.dark : skin, 0.05));
  }
  part('b-body');
  if (spec.id !== 'soyuz') {
    const nose = lathe([[r, s.h - r * 3], [r * 0.95, s.h - r * 2.3], [r * 0.55, s.h - r * 0.9], [r * 0.2, s.h - r * 0.15], [0, s.h]], m.paint);
    if (spec.id === 'ariane' || spec.id === 'longmarch') {
      // The tip leans against the core, so that the wind slides past both.
      const p = nose.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) - r * 0.85 * Math.max(0, (p.getY(i) - s.h + r * 3) / (r * 3)) ** 1.6);
      nose.geometry.computeVertexNormals();
    }
    g.add(nose);
  }
  part('b-nose');
  if (spec.id === 'heavy') homing(m, g, r, s.h - r * 3 - 1, 'b');
  return g;
}

/** Height of the capsule's docking ring above the foot of its trunk, metres. */
export const CAPSULE_RING = 7.85;
/** Crew capsule on its trunk, `h` metres tall. Without a height the nose is swung open and shows the docking ring. */
export function addCapsule(cap: THREE.Group, part: (name: string) => void, m: Mats, under: number, r: number, h: number | null) {
  cap.add(tube(under, r, 0, 0.4, m.dark), tube(r, r, 0.4, 4.1, m.paint));
  cap.add(mesh(new THREE.CylinderGeometry(r + 0.02, r + 0.02, 3.3, 24, 1, true, 0, Math.PI), m.cells, 2.3));
  // A floor with beams closes the trunk near its foot, a collar joins it to the capsule.
  cap.add(disc(r, 0.42, m.steel, false), ring(r * 0.5, 0.4, m.dark, 0.05), tube(r * 0.985, r * 0.985, 4.1, 4.6, m.dark));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    cap.add(strut(v(Math.cos(a) * r * 0.5, 0.4, Math.sin(a) * r * 0.5), v(Math.cos(a) * r * 0.97, 0.4, Math.sin(a) * r * 0.97), 0.05, m.dark));
  }
  part('trunk');
  cap.add(lathe([[0, 4.12], [r * 0.7, 4.16], [r, 4.5], [r, 4.7]], m.shield));
  part('shield');
  const wall: Array<[number, number]> = [[r, 4.7], [r * 0.97, 5.2], [r * 0.62, 7.2], [r * 0.45, 7.7]];
  if (h === null) {
    const lid = lathe([[r * 0.45, 0], [r * 0.2, 0.36], [0, 0.4]], m.paint);
    lid.position.x = -r * 0.45;
    const hinge = new THREE.Group();
    hinge.position.set(r * 0.45, 7.7, 0);
    hinge.rotation.z = -1.9;
    hinge.add(lid);
    cap.add(lathe(wall, m.paint), disc(r * 0.45, 7.7, m.dark), tube(0.8, 0.8, 7.7, CAPSULE_RING, m.steel, 40), ring(0.8, CAPSULE_RING, m.dark, 0.05), hinge);
  } else cap.add(lathe([...wall, [r * 0.2, h - 0.04], [0, h]], m.paint));
  for (const a of [-0.5, 0.5]) cap.add(mesh(new THREE.CylinderGeometry(r * 0.86, r * 0.95, 0.6, 8, 1, true, a - 0.16, 0.32), m.glass, 5.85));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pod = mesh(new THREE.CapsuleGeometry(0.33, 1.2, 6, 12), m.dark, 5.4);
    pod.position.set(Math.cos(a) * r * 0.96, 5.4, Math.sin(a) * r * 0.96);
    pod.rotation.set(-Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3);
    cap.add(pod);
  }
}

function buildCap(m: Mats, spec: RocketSpec, under: number, skin: THREE.Material, crew: THREE.Object3D | null, look: Livery) {
  const cap = new THREE.Group();
  const shed = new THREE.Group();
  const part = sections(cap);
  const off = sections(shed);
  const { kind, d, h } = spec.load;
  const r = d / 2;
  if (kind === 'fairing') {
    cap.add(tube(under, Math.min(under, r) * 0.7, 0, 1.2, m.steel));
    part('adapter');
    cap.add(mesh(new THREE.BoxGeometry(r * 0.9, h * 0.32, r * 0.9), m.foil, 1.2 + h * 0.2));
    for (const s of [-1, 1]) {
      const wing = mesh(new THREE.BoxGeometry(0.05, h * 0.36, r * 0.8), m.cells, 1.2 + h * 0.2);
      wing.position.x = s * r * 0.55;
      cap.add(wing);
    }
    const dish = lathe([[0.02, 0], [r * 0.25, 0.08], [r * 0.42, 0.3]], m.paint, 28);
    dish.position.y = 1.2 + h * 0.37;
    cap.add(dish);
    part('satellite');
    for (const s of [0, 1]) {
      const pts = [[under, 0], [r, Math.max(0.6, (r - under) * 1.5)], [r, h * 0.55], [r * 0.82, h * 0.74], [r * 0.5, h * 0.9], [r * 0.2, h * 0.98], [0, h]].map(([x, y]) => new THREE.Vector2(x, y));
      const shell = mesh(new THREE.LatheGeometry(pts, 40, s * Math.PI, Math.PI), m.paint);
      const foot = Math.max(0.6, (r - under) * 1.5);
      // Each shell carries its own copy, so nothing is torn when they part.
      label(look, { on: shell, r, y0: foot + 0.3, y1: h * 0.55, color: m.paint.color.getHex() }, [s * Math.PI + Math.PI / 2], { flag: true, emblem: true }, 1.3);
      shed.add(shell);
    }
    off('fairing');
  } else if (kind === 'capsule') {
    addCapsule(cap, part, m, under, r, h);
    part('capsule');
  } else if (kind === 'orion') {
    cap.add(tube(under, 2.05, 0, 1.2, m.white));
    part('adapter');
    cap.add(tube(2.05, 2.05, 1.3, 4.3, m.white), disc(2.05, 1.3, m.foil, false), lathe([[2.05, 4.3], [2.5, 4.7]], m.white));
    for (let i = 0; i < 4; i++) {
      const fold = mesh(new THREE.BoxGeometry(1.4, 2.6, 0.1), m.cells, 2.8);
      const a = (i / 4) * Math.PI * 2;
      fold.position.set(Math.sin(a) * 2.2, 2.8, Math.cos(a) * 2.2);
      fold.rotation.y = a;
      cap.add(fold);
    }
    part('service');
    if (crew) {
      const c = crew.clone();
      c.position.y = 4.75;
      cap.add(c);
    } else cap.add(lathe([[0, 4.7], [2.5, 4.9], [2.5, 5.3], [1, 7.9], [0, 8]], m.shell));
    part('capsule');
    shed.add(lathe([[2.62, 4.7], [2.6, 5.5], [2.2, 6.8], [1.55, 8.5], [1, 10.3], [0.62, 11.9], [0.46, 12.7]], m.white), tube(0.46, 0.46, 12.7, 20.7, m.paint, 32), lathe([[0.46, 20.7], [0.4, 21.5], [0, 23.1]], m.paint, 32));
    off('tower');
  } else if (kind === 'apollo') {
    const legs = new THREE.Group();
    legs.add(mesh(new THREE.CylinderGeometry(1.7, 2, 1.7, 8), m.gold, 2.2), mesh(new THREE.CylinderGeometry(1.2, 1.5, 1.9, 10), m.foil, 4));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      legs.add(strut(v(Math.cos(a) * 1.8, 3, Math.sin(a) * 1.8), v(Math.cos(a) * 2.3, 0.6, Math.sin(a) * 2.3), 0.09, m.gold));
    }
    cap.add(legs);
    part('lunar');
    cap.add(mesh(new THREE.CylinderGeometry(1.95, under, 8.5, 48, 1, true), m.paint, 4.25));
    part('adapter');
    cap.add(tube(1.95, 1.95, 8.5, 12.8, m.steel), disc(1.95, 12.8, m.steel));
    const main = bell(1.2, 0.3, 2.6, m.nozzle);
    main.position.y = 5.7;
    cap.add(main);
    part('service');
    cap.add(lathe([[0, 12.8], [1.95, 13], [1.95, 13.2], [0.5, 16], [0, 16.2]], m.shell));
    part('capsule');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      shed.add(strut(v(Math.cos(a) * 0.65, 15.6, Math.sin(a) * 0.65), v(Math.cos(a) * 0.3, 18.8, Math.sin(a) * 0.3), 0.06, m.steel));
    }
    shed.add(tube(0.35, 0.33, 18.8, 23.5, m.paint, 24), lathe([[0.33, 23.5], [0.2, 24.6], [0, 25]], m.paint, 24));
    off('tower');
  } else {
    const nose = lathe([[r, 0], [r * 0.98, h * 0.25], [r * 0.82, h * 0.55], [r * 0.5, h * 0.82], [r * 0.18, h * 0.97], [0, h]], skin);
    cap.add(nose);
    const tiles = nose.clone();
    tiles.material = m.dark;
    tiles.geometry = new THREE.LatheGeometry([[r, 0], [r * 0.98, h * 0.25], [r * 0.82, h * 0.55], [r * 0.5, h * 0.82], [r * 0.18, h * 0.97], [0, h]].map(([x, y]) => new THREE.Vector2(x * 1.006, y)), 48, 0, Math.PI);
    cap.add(tiles);
    for (const z of [-1, 1]) {
      const flap = mesh(new THREE.BoxGeometry(0.3, 5.5, 2.2), m.dark, h * 0.35);
      flap.position.z = z * (r + 0.7);
      flap.rotation.x = z * -0.25;
      cap.add(flap);
    }
    part('nose');
  }
  return { cap, shed };
}

/** Puts flag, words and patterns on the tanks, clear of fins, legs, roll marks and heat tiles. */
function decorate(look: Livery, spec: RocketSpec, stages: Array<ReturnType<typeof buildStage>>) {
  stages.forEach(({ walls }, i) => {
    walls.forEach((w, k) => pattern(look, w, k === 1));
    const free = walls.map((w) => {
      let { y0, y1 } = w;
      if (spec.id === 'saturn' && i === 0) {
        if (w === walls[0]) y1 = Math.min(y1, 16);
        else y1 -= 4.5;
      }
      if (['falcon', 'heavy'].includes(spec.id) && i === 0) y0 = Math.max(y0, 11);
      if (spec.id === 'glenn' && i === 0) {
        y0 = Math.max(y0, 16.5);
        y1 = Math.min(y1, spec.stages[0].h - 5);
      }
      const edge = Math.min(w.r * 0.35, (y1 - y0) * 0.08);
      return { ...w, y0: y0 + edge, y1: y1 - edge };
    }).sort((a, b) => b.y1 - b.y0 - (a.y1 - a.y0));
    // Front and back; the ship of Starship shows only the side without tiles.
    const sides = spec.id === 'starship' && i === 1 ? [Math.PI * 1.25, Math.PI * 1.75] : [0, Math.PI];
    const room = sides[0] ? 1.25 : 1.6;
    const text = i === 0 ? look.text : i === 1 ? look.small : '';
    // Long words on a short, wide tank get all of it, and the flag moves to the other one.
    const { r, y0, y1 } = free[0];
    const tight = i === 0 && !look.sideways && (y1 - y0) / text.length < r;
    label(look, free[0], sides, { flag: !tight, text }, room);
    if (i === 0) label(look, free[1], sides, { flag: tight, emblem: true }, room);
  });
}

/** Any rocket from its numbers, at true size in metres, engines at y = 0. `crew` is Orion's crew module. */
export function buildRocket(m: Mats, spec: RocketSpec, crew: THREE.Object3D | null = null, look: Livery = BUILT): RocketModel {
  const root = new THREE.Group();
  const last = spec.stages.length - 1;
  const base = (i: number) => spec.paint[Math.min(i, spec.paint.length - 1)];
  const skins = spec.stages.map((_, i) => paintOf(m, (i ? look.upper : look.body) < 0 ? base(i) : i ? look.upper : look.body, look.finish));
  if (look.nose >= 0) {
    const nose = m.paint.clone();
    nose.color.setHex(look.nose);
    m = { ...m, paint: nose };
  }
  const plumes: Plume[][] = [];
  let y = 0;
  const built = spec.stages.map((s, i) => {
    plumes.push([]);
    const next = spec.stages[i + 1];
    const b = buildStage(m, s, i, skins[i], next ? { d: next.d, bell: next.bell } : null, plumes[i]);
    b.group.position.y = y;
    y += s.h;
    root.add(b.group);
    return b;
  });
  dress(m, spec, built);
  decorate(look, spec, built);
  const { cap, shed } = buildCap(m, spec, spec.stages[last].d / 2, skins[last], crew, look);
  cap.position.y = shed.position.y = y;
  root.add(cap, shed);
  const straps: THREE.Group[] = [];
  const strapPlumes: Plume[] = [];
  if (spec.straps) {
    const { count, d } = spec.straps;
    const skin = paintOf(m, look.booster < 0 ? spec.paint[spec.paint.length - 1] : look.booster, look.finish);
    for (let i = 0; i < count; i++) {
      const g = buildStrap(m, spec, skin, strapPlumes);
      // Pairs sit in front of and behind the picture plane, so both show beside the core.
      const a = (i / count) * Math.PI * 2 + (count === 4 ? Math.PI / 4 : 0);
      const out = spec.stages[0].d / 2 + d / 2 + 0.25;
      g.position.set(Math.cos(a) * out, 0, Math.sin(a) * out);
      g.rotation.y = -a;
      root.add(g);
      straps.push(g);
    }
  }
  for (const g of [...built.map((b) => b.group), ...straps]) fuse(g);
  const box = new THREE.Box3().setFromObject(cap).union(new THREE.Box3().setFromObject(shed));
  return { root, height: box.max.y, straps, stages: built.map((b) => b.group), cap, shed, strapPlumes, plumes };
}
