import { loadFlag } from '../hangar/flags';
import { loadLivery, type Livery } from '../hangar/livery';
import { coat, label, letters, pattern, type Skin } from '../hangar/paint';
import { buildCanopy, ringsOf, type Cloth } from './parachute';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getSharedGLTFLoader } from './loader';

/**
 * Artemis II vehicle at true size, metres, +Y up. The Orion crew module, RS-25 nozzles and Mobile
 * Launcher are NASA models; the rest is built here because NASA's public SLS file is damaged.
 */
const SEG = 72;
const DIM = {
  coreR: 4.2, coreBase: 5.2, coreTop: 64.6, lvsaTop: 72, upperTop: 74.6, adapterTop: 76, crewBase: 79.6,
  srbR: 1.855, srbTop: 54, srbZ: 6.45,
};
export const STACK_HEIGHT = 98;
export const DECK_HEIGHT = 15.3;

function noiseCanvas(w: number, h: number, base: [number, number, number], spread: number, paint?: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  c.fillStyle = `rgb(${base.join(',')})`;
  c.fillRect(0, 0, w, h);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < (w * h) / 90; i++) {
    const d = (rnd() - 0.5) * spread;
    c.fillStyle = `rgba(${base.map((v) => Math.round(v + d)).join(',')},0.35)`;
    const s = 1 + rnd() * 7;
    c.fillRect(rnd() * w, rnd() * h, s, s * (1 + rnd() * 3));
  }
  paint?.(c);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Walls are seen from both sides: tanks and stages open up when they come apart. Shadows still come from the far side, or lit walls would speckle. */
export const WALL = { side: THREE.DoubleSide, shadowSide: THREE.BackSide } as const;
const std = (color: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...WALL, ...extra });

export function materials() {
  const foam = noiseCanvas(2048, 2048, [186, 98, 42], 46, (c) => {
    // Barrel welds and the darker intertank band.
    c.fillStyle = 'rgba(90,40,14,0.35)';
    for (const y of [180, 420, 640, 960, 1180, 1400, 1620, 1840]) c.fillRect(0, y, 2048, 5);
    c.fillStyle = 'rgba(120,58,24,0.28)';
    c.fillRect(0, 640, 2048, 230);
  });
  const booster = noiseCanvas(512, 1024, [232, 230, 224], 16, (c) => {
    c.scale(0.5, 0.5);
    c.fillStyle = 'rgba(70,70,70,0.5)';
    for (const y of [330, 660, 990, 1320, 1650]) c.fillRect(0, y, 1024, 9);
    // Photogrammetry checkers.
    c.fillStyle = '#16181a';
    for (const x of [0, 256, 512, 768]) {
      for (const y of [270, 1590]) {
        c.fillRect(x + 90, y, 38, 38);
        c.fillRect(x + 128, y + 38, 38, 38);
      }
    }
    c.fillRect(0, 60, 1024, 26);
  });
  const panel = noiseCanvas(1024, 512, [226, 226, 222], 12, (c) => {
    c.strokeStyle = 'rgba(80,84,88,0.55)';
    c.lineWidth = 2;
    for (let x = 0; x < 1024; x += 128) c.strokeRect(x, 0, 128, 256);
    for (let x = 64; x < 1024; x += 128) c.strokeRect(x, 256, 128, 256);
  });
  const cells = noiseCanvas(1024, 512, [18, 26, 62], 14, (c) => {
    c.strokeStyle = 'rgba(190,196,210,0.75)';
    c.lineWidth = 2;
    for (let x = 0; x <= 1024; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke(); }
    for (let y = 0; y <= 512; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(1024, y); c.stroke(); }
    c.fillStyle = '#b9bcc4';
    for (const x of [338, 680]) c.fillRect(x, 0, 8, 512);
  });
  return {
    foam: std(0xffffff, 0.94, 0, { map: foam, bumpMap: foam, bumpScale: 1.2 }),
    intertank: std(0xa9592a, 0.95),
    booster: std(0xffffff, 0.55, 0.02, { map: booster }),
    white: std(0xffffff, 0.5, 0.05, { map: panel }),
    paint: std(0xe9e8e3, 0.5),
    dark: std(0x24262a, 0.65, 0.3),
    steel: std(0x9da2a8, 0.32, 0.9),
    foil: std(0xb4b6ba, 0.38, 0.85, { flatShading: true }),
    gold: std(0xb98a3d, 0.35, 0.85),
    nozzle: std(0x4d443c, 0.45, 0.75),
    pipe: std(0x8d8479, 0.4, 0.8),
    shield: std(0x4a2c1c, 0.9),
    shell: std(0x9ea2a6, 0.35, 0.55),
    glass: std(0x05070a, 0.08, 0.4),
    cells: std(0xffffff, 0.28, 0.35, { map: cells }),
  };
}
export type Mats = ReturnType<typeof materials>;

export const mesh = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => {
  const o = new THREE.Mesh(g, m);
  o.position.y = y;
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
};
/** Names the pieces of a model as it is built, so the hangar can take it apart: each call covers everything added since the last one. */
export function sections(root: THREE.Object3D): (name: string) => void {
  let from = root.children.length;
  return (name) => {
    for (; from < root.children.length; from++) root.children[from].userData.part = name;
  };
}
/** Joins the still pieces of a model that share a material and a name, so that it is drawn in few calls. Groups are left alone. */
export function fuse(root: THREE.Object3D): void {
  const sets = new Map<string, THREE.Mesh[]>();
  for (const o of root.children) {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || Array.isArray(o.material) || o.children.length) continue;
    const key = `${o.material.uuid} ${o.userData.part ?? ''} ${o.castShadow}`;
    sets.set(key, [...(sets.get(key) ?? []), o]);
  }
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    const flat = set.some((o) => !o.geometry.index);
    const one = mergeGeometries(set.map((o) => {
      o.updateMatrix();
      const g = o.geometry.index && flat ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      return g.applyMatrix4(o.matrix);
    }));
    const joined = new THREE.Mesh(one, set[0].material);
    joined.castShadow = set[0].castShadow;
    joined.receiveShadow = set[0].receiveShadow;
    joined.renderOrder = set[0].renderOrder;
    joined.userData.part = set[0].userData.part;
    root.remove(...set);
    root.add(joined);
  }
}
/** Tapered tube from y0 to y1. */
export const tube = (r0: number, r1: number, y0: number, y1: number, m: THREE.Material, seg = SEG) =>
  mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1, true), m, (y0 + y1) / 2);
export const disc = (r: number, y: number, m: THREE.Material, up = true) => {
  const d = mesh(new THREE.CircleGeometry(r, SEG), m, y);
  d.rotation.x = up ? -Math.PI / 2 : Math.PI / 2;
  return d;
};
/** Surface of revolution. Profiles may be given top-down or bottom-up; faces always point outward. */
export const lathe = (pts: Array<[number, number]>, m: THREE.Material, seg = SEG) => {
  const up = pts[0][1] <= pts[pts.length - 1][1] ? pts : [...pts].reverse();
  return mesh(new THREE.LatheGeometry(up.map(([r, y]) => new THREE.Vector2(r, y)), seg), m);
};
export const ring = (r: number, y: number, m: THREE.Material, t = 0.06) => {
  const o = mesh(new THREE.TorusGeometry(r, t, 8, SEG), m, y);
  o.rotation.x = Math.PI / 2;
  return o;
};
export function strut(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const d = b.clone().sub(a);
  const o = mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), m);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return o;
}
/** Contoured engine bell with its exit at y = 0. */
export function bell(exit: number, throat: number, h: number, m: THREE.Material) {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    pts.push([throat + (exit - throat) * Math.pow(1 - u, 0.62), h * u]);
  }
  pts.push([throat * 1.6, h * 1.12], [throat * 1.7, h * 1.32]);
  return lathe(pts, m, 40);
}

/** Exhaust plume: a soft additive cone, exit at y = 0, pointing down. */
export interface Plume {
  mesh: THREE.Mesh;
  set(power: number, vacuum: number, time: number): void;
}
export function makePlume(radius: number, length: number, core: number, edge: number): Plume {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 40, 40, true);
  geo.translate(0, -0.5, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uT: { value: 0 }, uP: { value: 0 }, uV: { value: 0 },
      uCore: { value: new THREE.Color(core) }, uEdge: { value: new THREE.Color(edge) },
    },
    vertexShader: `
      uniform float uV; varying float vD; varying vec3 vN; varying vec3 vP;
      void main() {
        vD = -position.y;
        float flare = mix(1.0 + vD * 1.1, 1.0 + pow(max(vD, 0.0), 0.55) * 5.5, uV);
        vec3 p = vec3(position.x * flare, position.y, position.z * flare);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * vec3(position.x, 0.12, position.z)); vP = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uT, uP, uV; uniform vec3 uCore, uEdge; varying float vD; varying vec3 vN; varying vec3 vP;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(-vP)));
        float shocks = 0.82 + 0.18 * sin(vD * 60.0 - uT * 26.0) * (1.0 - uV);
        float a = pow(max(facing, 0.0), 1.6) * pow(max(0.0, 1.0 - vD), mix(1.3, 2.4, uV)) * shocks * uP * mix(1.0, 0.6, uV);
        gl_FragColor = vec4(mix(uEdge, uCore, clamp(facing * (1.0 - vD * 1.3), 0.0, 1.0)) * a * mix(2.6, 2.0, uV), min(a * 1.3, 1.0));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 3;
  m.visible = false;
  return {
    mesh: m,
    set(power, vacuum, time) {
      m.visible = power > 0.01;
      mat.uniforms.uP.value = power;
      mat.uniforms.uV.value = vacuum;
      mat.uniforms.uT.value = time;
      const flicker = 1 + 0.04 * Math.sin(time * 47);
      m.scale.set(radius, length * (0.6 + 0.4 * power) * flicker, radius);
    },
  };
}

function buildBooster(m: Mats, side: 1 | -1) {
  const g = new THREE.Group();
  const r = DIM.srbR;
  g.add(tube(r, r, 3.2, 47.6, m.booster));
  g.add(lathe([[2.62, 0.3], [2.62, 0.7], [r + 0.02, 3.3]], m.paint));
  g.add(disc(r, 3.2, m.dark, false));
  const nozzle = bell(1.85, 0.75, 2.2, m.nozzle);
  nozzle.position.y = -0.9;
  g.add(nozzle);
  for (const y of [3.3, 11.4, 19.6, 27.8, 36, 44.2]) g.add(ring(r + 0.01, y, m.dark, 0.07));
  g.add(lathe([[r, 47.6], [r, 49.4], [1.5, 51], [0.9, 52.8], [0.35, 53.8], [0, 54]], m.paint));
  // Forward and aft separation motors.
  for (let i = 0; i < 4; i++) {
    const x = -0.6 + i * 0.4;
    const bsm = mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.6, 12), m.dark, 50.4);
    bsm.position.x = x;
    bsm.position.z = side * 1.62;
    const aft = bsm.clone();
    aft.position.set(x, 2, side * 2.1);
    g.add(bsm, aft);
  }
  const tunnel = mesh(new THREE.BoxGeometry(0.34, 43, 0.22), m.paint, 25.4);
  tunnel.position.x = r + 0.05;
  g.add(tunnel);
  const plume = makePlume(2.5, 105, 0xfff0c4, 0xff7a1c);
  plume.mesh.position.y = -0.9;
  g.add(plume.mesh);
  fuse(g);
  g.position.z = side * DIM.srbZ;
  return { group: g, plume };
}

/** Repaints the materials of the rocket the way the player chose in the hangar. The foam keeps its rough surface. */
function repaint(m: Mats, look: Livery): Mats {
  if (look.body >= 0) {
    m.foam.map = null;
    m.intertank.color.setHex(look.body).multiplyScalar(0.8);
  }
  coat(m.foam, look.body, look.finish);
  coat(m.booster, look.booster, look.finish);
  coat(m.paint, look.nose, 'original');
  return m;
}
const FOAM = 0xba622a;

function buildCore(m: Mats, rs25: THREE.Object3D, look: Livery) {
  const g = new THREE.Group();
  const R = DIM.coreR;
  const wall = tube(R, R, DIM.coreBase, DIM.coreTop - 0.4, m.foam, 96);
  g.add(wall);
  const color = look.body < 0 ? FOAM : look.body;
  const low: Skin = { on: wall, r: R, y0: 8, y1: 38.6, color };
  const high: Skin = { on: wall, r: R, y0: 46.6, y1: DIM.coreTop - 1, color };
  pattern(look, low, false);
  pattern(look, high, true);
  // The strip between a booster and a feed line that the cameras see, and the same on the far side.
  label(look, low, [0.9, -2.36], { text: look.text }, 0.85);
  label(look, high, [0.6, -2.4], { flag: true, emblem: true }, 1.4);
  g.add(lathe([[R, DIM.coreTop - 0.4], [R + 0.05, DIM.coreTop - 0.2], [R, DIM.coreTop]], m.paint));
  // The end of the oxygen tank, seen once the upper stage has left.
  g.add(lathe([[R - 0.02, 60.4], [R * 0.86, 61], [R * 0.5, 61.6], [0, 61.8]], m.foam));
  // Corrugated intertank.
  const ribs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.075, 6.4, 6), m.intertank, 128);
  const mat = new THREE.Matrix4();
  for (let i = 0; i < 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    ribs.setMatrixAt(i, mat.makeTranslation(Math.cos(a) * (R + 0.02), 42.6, Math.sin(a) * (R + 0.02)));
  }
  ribs.castShadow = true;
  g.add(ribs, ring(R + 0.03, 39.3, m.intertank, 0.1), ring(R + 0.03, 45.9, m.intertank, 0.1));
  // Engine section, boat tail and base heat shield.
  g.add(lathe([[R, DIM.coreBase], [R + 0.06, 5], [3.9, 3.4], [3.55, 2.9]], m.paint), disc(3.55, 2.9, m.dark, false));
  // LOX feedlines and the systems tunnel.
  for (const s of [-1, 1]) {
    const x = s * (R + 0.32);
    g.add(strut(new THREE.Vector3(x, 7, 0.9), new THREE.Vector3(x, 45.2, 0.9), 0.24, m.foam));
    g.add(strut(new THREE.Vector3(x, 45.2, 0.9), new THREE.Vector3(s * (R - 0.2), 46.6, 0.9), 0.24, m.foam));
    for (let y = 9; y < 45; y += 6) {
      const b = mesh(new THREE.BoxGeometry(0.7, 0.14, 0.6), m.paint, y);
      b.position.set(x - s * 0.1, y, 0.9);
      g.add(b);
    }
  }
  const tunnel = mesh(new THREE.BoxGeometry(0.4, 56, 0.9), m.intertank, 35);
  tunnel.position.x = -R - 0.1;
  tunnel.position.z = -1.1;
  g.add(tunnel);
  // Booster attach struts.
  for (const s of [-1, 1]) {
    const z = (r: number) => s * r;
    g.add(strut(new THREE.Vector3(0, 42.6, z(R)), new THREE.Vector3(0, 42.6, z(4.7)), 0.4, m.paint));
    for (const x of [-1.5, 1.5]) g.add(strut(new THREE.Vector3(x, 7.4, z(R - 0.35)), new THREE.Vector3(x * 0.5, 7.4, z(5.2)), 0.16, m.steel));
  }
  const plumes: Plume[] = [];
  for (const [x, z] of [[1.55, 1.55], [-1.55, 1.55], [1.55, -1.55], [-1.55, -1.55]]) {
    const e = rs25.clone();
    e.position.set(x, 0, z);
    g.add(e);
    const p = makePlume(1.1, 34, 0xdfe9ff, 0x6f8dff);
    p.mesh.position.set(x, 0.05, z);
    g.add(p.mesh);
    plumes.push(p);
  }
  fuse(g);
  return { group: g, plumes };
}

/** Interim Cryogenic Propulsion Stage, separable from the core. */
function buildUpper(m: Mats, skin: THREE.Material) {
  const g = new THREE.Group();
  g.add(tube(2.55, 2.55, 69.2, DIM.upperTop, skin));
  g.add(lathe([[2.55, 69.2], [2.2, 68.5], [1.2, 68], [0, 67.9]], skin));
  g.add(lathe([[1.62, 65.4], [1.62, 67.4], [1.2, 68]], m.paint), disc(1.62, 65.4, m.dark, false));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const b = ((i + 0.5) / 6) * Math.PI * 2;
    g.add(strut(new THREE.Vector3(Math.cos(a) * 2.45, 69.2, Math.sin(a) * 2.45), new THREE.Vector3(Math.cos(b) * 1.6, 67.2, Math.sin(b) * 1.6), 0.06, m.steel));
  }
  for (const a of [0.6, 2.4, 4.1]) {
    const cop = mesh(new THREE.SphereGeometry(0.42, 24, 16), m.gold, 66.2);
    cop.position.x = Math.cos(a) * 1.95;
    cop.position.z = Math.sin(a) * 1.95;
    g.add(cop);
  }
  const rl10 = bell(1.07, 0.2, 2.6, m.nozzle);
  rl10.position.y = 62.2;
  g.add(rl10);
  g.add(lathe([[2.55, DIM.upperTop], [2.62, DIM.upperTop + 0.2], [2.6, DIM.adapterTop]], m.white));
  // The end of the hydrogen tank, seen once Orion has left.
  g.add(lathe([[2.54, 74.1], [2.1, 74.5], [1.2, 74.8], [0, 74.9]], skin));
  const plume = makePlume(1, 22, 0xe6efff, 0x5a7cff);
  plume.mesh.position.y = 62.2;
  g.add(plume.mesh);
  fuse(g);
  return { group: g, plume };
}

export function buildServiceModule(m: Mats) {
  const g = new THREE.Group();
  const part = sections(g);
  const r = 2.05;
  const [y0, y1] = [76.3, 79.1];
  g.add(tube(r, r, y0, y1, m.white), disc(r, y0, m.dark, false));
  // The base: a ring and beams that carry the engine, with wrinkled foil between them.
  g.add(ring(r - 0.04, y0, m.steel, 0.05), ring(1.02, y0 - 0.03, m.steel, 0.045), lathe([[0.34, y0 - 0.42], [0.62, y0 - 0.14], [1, y0 - 0.02]], m.gold, 24));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const at = (d: number, y: number) => new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d);
    g.add(strut(at(0.95, y0 - 0.03), at(r - 0.05, y0 - 0.03), 0.04, m.steel));
    const quilt = mesh(new THREE.SphereGeometry(0.42, 7, 5), m.foil, y0);
    quilt.scale.set(1, 0.16, 1);
    const b = a + Math.PI / 8;
    quilt.position.set(Math.cos(b) * 1.5, y0, Math.sin(b) * 1.5);
    quilt.rotation.y = i;
    g.add(quilt);
  }
  g.add(lathe([[r, y1], [2.5, y1 + 0.35], [2.51, 79.7]], m.white), lathe([[0, 79.3], [2.5, 79.66]], m.dark));
  // Radiator panels around the barrel.
  for (let i = 0; i < 6; i++) {
    const p = mesh(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 2, 12, 1, true, (i / 6) * Math.PI * 2 + 0.06, Math.PI / 3 - 0.12), m.paint, 77.8);
    g.add(p);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const seam = mesh(new THREE.BoxGeometry(0.05, 2.3, 0.07), m.steel, 77.75);
    seam.position.x = Math.sin(a) * (r + 0.03);
    seam.position.z = Math.cos(a) * (r + 0.03);
    seam.rotation.y = a + Math.PI / 2;
    g.add(seam);
  }
  g.add(ring(r + 0.04, 76.62, m.steel, 0.025), ring(r + 0.04, 78.9, m.steel, 0.025));
  part('tanks');
  // Main engine (Shuttle OMS-E heritage), auxiliaries and roll thrusters.
  const main = bell(0.55, 0.12, 1.1, m.nozzle);
  main.position.y = 75.1;
  g.add(main);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2 + (i % 2 ? 0.12 : -0.12);
    const b = bell(0.15, 0.04, 0.3, m.nozzle);
    b.position.set(Math.cos(a) * 1.5, 75.95, Math.sin(a) * 1.5);
    g.add(b);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const pod = mesh(new THREE.BoxGeometry(0.24, 0.34, 0.5), m.dark, 78.6);
    pod.position.x = Math.cos(a) * (r + 0.1);
    pod.position.z = Math.sin(a) * (r + 0.1);
    pod.rotation.y = -a;
    g.add(pod);
    for (const [y, side] of [[0.24, 0], [-0.24, 0], [0, 0.32], [0, -0.32]]) {
      const n = bell(0.075, 0.025, 0.13, m.nozzle);
      n.position.set(Math.cos(a) * (r + 0.14) - Math.sin(a) * side, 78.6 + y, Math.sin(a) * (r + 0.14) + Math.cos(a) * side);
      // The open end points away from the pod.
      n.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-Math.sin(a) * Math.sign(side), Math.sign(y), Math.cos(a) * Math.sign(side)));
      g.add(n);
    }
  }
  part('engines');
  fuse(g);
  // Four wings, three panels each, about 19 m tip to tip.
  const wings: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const wing = new THREE.Group();
    wing.add(strut(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), 0.07, m.steel));
    for (let k = 0; k < 3; k++) {
      const panel = mesh(new THREE.BoxGeometry(2.05, 0.05, 1.9), m.dark);
      const cells = mesh(new THREE.PlaneGeometry(2.05, 1.9), m.cells, 0.03);
      cells.rotation.x = -Math.PI / 2;
      panel.position.x = cells.position.x = 2 + k * 2.15;
      wing.add(panel, cells);
      wing.add(strut(new THREE.Vector3(0.97 + k * 2.15, 0, -0.7), new THREE.Vector3(0.97 + k * 2.15, 0, 0.7), 0.05, m.steel));
      // Frame and ribs on the back.
      for (const z of [-0.93, -0.31, 0.31, 0.93]) {
        const rib = mesh(new THREE.BoxGeometry(2.05, 0.03, 0.035), m.paint);
        rib.position.set(2 + k * 2.15, -0.04, z);
        wing.add(rib);
      }
      for (const x of [-1, 0, 1]) {
        const rib = mesh(new THREE.BoxGeometry(0.035, 0.03, 1.88), m.paint);
        rib.position.set(2 + k * 2.15 + x, -0.04, 0);
        wing.add(rib);
      }
    }
    fuse(wing);
    const holder = new THREE.Group();
    holder.rotation.y = (i / 4) * Math.PI * 2 + Math.PI / 4;
    wing.position.set(r, 76.8, 0);
    holder.add(wing);
    g.add(holder);
    wings.push(wing);
  }
  part('wings');
  const plume = makePlume(0.55, 9, 0xe8e2ff, 0x8a7cff);
  plume.mesh.position.y = 75.1;
  g.add(plume.mesh);
  // Aluminium fairing panels that cover the module until after the boosters leave.
  const fairing = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    fairing.add(mesh(new THREE.CylinderGeometry(2.62, 2.6, 3.6, 24, 1, true, (i / 3) * Math.PI * 2, (Math.PI * 2) / 3 - 0.01), m.white, 77.8));
  }
  return { group: g, wings, plume, fairing };
}

export function buildAbortTower(m: Mats) {
  const g = new THREE.Group();
  // Boost cover over the crew module, then the ogive and motor tower.
  g.add(lathe([[2.62, 79.6], [2.6, 80.4], [2.2, 81.7], [1.55, 83.4], [1.0, 85.2], [0.62, 86.8], [0.46, 87.6]], m.white));
  g.add(tube(0.46, 0.46, 87.6, 95.6, m.paint, 32));
  g.add(lathe([[0.46, 95.6], [0.4, 96.4], [0.2, 97.5], [0, 98]], m.paint, 32));
  for (const y of [88.6, 92.2, 94.4]) g.add(ring(0.47, y, m.dark, 0.04));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const n = bell(0.24, 0.1, 0.5, m.dark);
    n.position.set(Math.cos(a) * 0.62, 88.8, Math.sin(a) * 0.62);
    n.rotation.set(Math.sin(a) * -0.5, 0, Math.cos(a) * 0.5);
    g.add(n);
  }
  fuse(g);
  return g;
}

const ORANGE = 0xd9551c;
const WHITE = 0xf1ede3;
/**
 * Parachutes above the crew module; scale animates inflation. An open canopy is about 0.7 times as wide as
 * the cloth laid flat, which is the size NASA gives.
 */
function buildChutes(count: number, lean: number, cloth: Cloth) {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const one = buildCanopy(cloth);
    const a = (i / count) * Math.PI * 2;
    one.rotation.set(Math.sin(a) * lean, i * 0.7, Math.cos(a) * lean);
    g.add(one);
  }
  g.position.y = DIM.crewBase + 3.1;
  g.visible = false;
  return g;
}

export interface Craft {
  root: THREE.Group;
  boosters: Array<{ group: THREE.Group; plume: Plume }>;
  core: { group: THREE.Group; plumes: Plume[] };
  lvsa: THREE.Object3D;
  upper: { group: THREE.Group; plume: Plume };
  service: ReturnType<typeof buildServiceModule>;
  las: THREE.Group;
  crew: THREE.Object3D;
  drogues: THREE.Group;
  mains: THREE.Group;
  launcher: THREE.Object3D;
}

/** NASA's model of Orion's crew module, in place on top of its service module. */
export async function loadCrewModule(m: Mats): Promise<THREE.Object3D> {
  const crew = (await getSharedGLTFLoader().loadAsync('/assets/artemis2/orion_cm.glb')).scene;
  crew.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = o.receiveShadow = true;
    const name = (o.material as THREE.Material).name;
    o.material = name === 'shield' ? m.shield : name === 'bay' ? m.dark : m.shell;
  });
  crew.position.y = DIM.crewBase;
  return crew;
}
/** Orion alone, solar wings open, nose up with the service module's engine at y = 0. */
export async function buildOrion(m: Mats): Promise<THREE.Group> {
  const inner = new THREE.Group();
  inner.add(buildServiceModule(m).group, await loadCrewModule(m));
  inner.position.y = -75.1;
  const orion = new THREE.Group();
  orion.add(inner);
  return orion;
}

export async function buildCraft(): Promise<Craft> {
  const loader = getSharedGLTFLoader();
  const load = async (name: string) => (await loader.loadAsync(`/assets/artemis2/${name}.glb`)).scene;
  const look = loadLivery('sls');
  const [crew, rs25, launcher] = await Promise.all([load('orion_cm'), load('rs25'), load('mobile_launcher'), letters(), loadFlag(look.flag)]);
  const m = repaint(materials(), look);
  const cone = coat(m.white.clone(), look.upper, look.finish);
  const swap = (root: THREE.Object3D, pick: (name: string) => THREE.Material | null) =>
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      const next = pick((o.material as THREE.Material).name);
      if (next) o.material = next;
    });
  swap(crew, (n) => (n === 'shield' ? m.shield : n === 'bay' ? m.dark : m.shell));
  swap(rs25, (n) => (n === 'nozzle' ? m.nozzle : m.pipe));
  swap(launcher, () => null);
  launcher.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = o.material as THREE.MeshStandardMaterial;
    // Railings are cut-outs; depth-tested alpha avoids sorting errors.
    if (mat.transparent) Object.assign(mat, { transparent: false, alphaTest: 0.4, depthWrite: true });
  });
  crew.position.y = DIM.crewBase;

  const root = new THREE.Group();
  const boosters = ([1, -1] as const).map((s) => buildBooster(m, s));
  const core = buildCore(m, rs25, look);
  const lvsa = lathe([[DIM.coreR, DIM.coreTop], [2.72, DIM.lvsaTop - 0.4], [2.62, DIM.lvsaTop]], cone, 96);
  const upper = buildUpper(m, look.upper < 0 ? m.foam : cone);
  const service = buildServiceModule(m);
  const las = buildAbortTower(m);
  // Drogues: 23 feet of ribbons. Mains: 116 feet of rings and sails, 265 feet from the capsule to the crown.
  const drogues = buildChutes(2, 0.09, { radius: 2.45, rise: 1.9, hem: 28, knot: 0, gores: 24, rings: ringsOf(9, 0.1, 1, 0.18), colour: (k) => (k % 2 ? WHITE : ORANGE) });
  const mains = buildChutes(3, 0.19, { radius: 12.4, rise: 10.5, hem: 70, knot: 0, gores: 80, rings: ringsOf(11, 0.05, 1, 0.09), colour: (k, ring) => (ring < 4 ? (k % 20 < 10 ? ORANGE : WHITE) : Math.floor(k / 10) % 2 ? WHITE : ORANGE) });
  root.add(...boosters.map((b) => b.group), core.group, lvsa, upper.group, service.group, service.fairing, las, crew, drogues, mains);
  launcher.position.y = -DECK_HEIGHT;
  return { root, boosters, core, lvsa, upper, service, las, crew, drogues, mains, launcher };
}
