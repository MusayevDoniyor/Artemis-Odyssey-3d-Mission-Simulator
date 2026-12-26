import { drawFlag, flagOf } from '../hangar/flags';
import * as THREE from 'three';

export const PRINTS = 500;
export const TRACKS = 3000;

export function buildRock(): THREE.Group {
  const g = new THREE.Group();
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const mat = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.96, flatShading: true });
  for (const [x, z, r] of [[0, 0, 0.62], [1.1, 0.5, 0.28], [-0.7, 0.9, 0.2], [0.5, -1, 0.17], [-1.3, -0.3, 0.12]]) {
    const geo = new THREE.IcosahedronGeometry(r, 3);
    const p = geo.getAttribute('position');
    const [a, b, c] = [rnd() * 9, rnd() * 9, rnd() * 9];
    for (let i = 0; i < p.count; i++) {
      const n = new THREE.Vector3().fromBufferAttribute(p, i).divideScalar(r);
      const k = 1 + 0.17 * Math.sin(n.x * 3 + a) * Math.cos(n.y * 4 + b) + 0.09 * Math.sin(n.z * 8 + c) * Math.sin(n.x * 7 + b);
      p.setXYZ(i, n.x * r * k * 1.15, Math.max(-0.4 * r, n.y * r * k * 0.8), n.z * r * k);
    }
    geo.computeVertexNormals();
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, r * 0.2 - 0.1, z);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  }
  return g;
}

/** The flag the player's Moon rocket carries, or a plain white one. */
export function buildFlag(steel: THREE.Material, id: string): THREE.Object3D {
  const flag = flagOf(id);
  const c = document.createElement('canvas');
  const wide = flag ? Math.min(1.6, 0.8 * flag.ratio) : 1.2;
  c.width = Math.round(wide * 320);
  c.height = 256;
  const g = c.getContext('2d')!;
  // Under the flag, and alone when there is none.
  g.fillStyle = '#f2f0ea';
  g.fillRect(0, 0, c.width, c.height);
  if (flag) drawFlag(g, flag, 0, 0, c.width, c.height);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(wide, 0.8, 24, 6);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 7) * 0.035 + Math.sin(p.getX(i) * 13 + p.getY(i) * 3) * 0.018);
  geo.computeVertexNormals();
  const cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.9, side: THREE.DoubleSide }));
  cloth.position.set(wide / 2 + 0.02, 1.75, 0);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.2, 8), steel);
  pole.position.y = 1.08;
  // A bar along the top holds the flag out: there is no wind here.
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, wide + 0.04, 8), steel);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(wide / 2 + 0.02, 2.16, 0);
  const o = new THREE.Group();
  o.add(cloth, pole, bar);
  return o;
}

/** Sheets of dust that fly outward in straight lines: with no air there are no billows. */
export function buildDust() {
  const parts: number[] = [];
  const idx: number[] = [];
  const SEG = 72;
  [0.012, 0.035, 0.075].forEach((slope, layer) => {
    const base = parts.length / 4;
    for (let r = 0; r <= 8; r++) {
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        const d = 3 + 85 * Math.pow(r / 8, 1.6);
        parts.push(Math.cos(a) * d, d * slope, Math.sin(a) * d, layer);
        if (r < 8 && i < SEG) {
          const k = base + r * (SEG + 1) + i;
          idx.push(k, k + 1, k + SEG + 1, k + 1, k + SEG + 2, k + SEG + 1);
        }
      }
    }
  });
  const g = new THREE.BufferGeometry();
  const b = new THREE.InterleavedBuffer(new Float32Array(parts), 4);
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(b, 3, 0));
  g.setAttribute('layer', new THREE.InterleavedBufferAttribute(b, 1, 3));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uP: { value: 0 }, uC: { value: new THREE.Color(0.62, 0.6, 0.56) } },
    vertexShader: 'attribute float layer; varying vec3 vP; varying float vL; void main(){ vP = position; vL = layer; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT, uP; uniform vec3 uC; varying vec3 vP; varying float vL;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float d = length(vP.xz); vec2 a = vP.xz / d;
        float s = n(vec2(a.x * 21.0 + vL * 7.0, a.y * 21.0) + d * 0.02) * 0.6 + 0.4 * n(vec2(a.x * 60.0, a.y * 60.0 + d * 0.12 - uT * 6.0));
        float f = smoothstep(3.0, 9.0, d) * smoothstep(88.0, 20.0, d) * smoothstep(0.25, 0.8, s);
        gl_FragColor = vec4(uC, f * uP * 0.36);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

/** Marks pressed into the soil; the oldest are reused once the supply runs out. */
export function buildPrints(): THREE.InstancedMesh {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 56;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0.75)';
  g.beginPath();
  g.roundRect(4, 6, 120, 44, 22);
  g.fill();
  g.fillStyle = 'rgba(190,186,178,0.55)';
  for (let x = 16; x < 114; x += 13) g.fillRect(x, 10, 5, 36);
  const geo = new THREE.PlaneGeometry(0.34, 0.15).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const m = new THREE.InstancedMesh(geo, mat, PRINTS);
  m.count = 0;
  m.frustumCulled = false;
  m.renderOrder = 1;
  return m;
}

/** Wheel tracks: short pressed strips laid along the way. */
export function buildTracks(): THREE.InstancedMesh {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.fillRect(0, 4, 64, 56);
  g.fillStyle = 'rgba(0,0,0,0.45)';
  for (let x = 4; x < 64; x += 16) g.fillRect(x, 4, 7, 56);
  const geo = new THREE.PlaneGeometry(0.62, 0.36).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const m = new THREE.InstancedMesh(geo, mat, TRACKS);
  m.count = 0;
  m.frustumCulled = false;
  m.renderOrder = 1;
  return m;
}

/** Upright solar panel, turned to a Sun that circles the horizon. */
export function buildArray(cells: THREE.Material, steel: THREE.Material): THREE.Group {
  const o = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 5.2, 2.4), cells);
  panel.position.y = 4.2;
  panel.castShadow = true;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6.8, 10), steel);
  mast.position.set(-0.08, 3.4, 0);
  o.add(panel, mast);
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 8), steel);
    const a = (i / 3) * Math.PI * 2;
    leg.position.set(Math.cos(a) * 0.65, 0.55, Math.sin(a) * 0.65);
    leg.rotation.set(Math.sin(a) * -0.95, 0, Math.cos(a) * 0.95);
    o.add(leg);
  }
  return o;
}

/** Sacks of soil stacked as a shield. */
export function buildBags(): THREE.Group {
  const o = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xcfc8b8, roughness: 0.95 });
  const geo = new THREE.SphereGeometry(0.42, 16, 10).scale(1.25, 0.55, 0.8);
  for (const [x, y, z] of [[0, 0.2, 0], [1, 0.2, 0.05], [-1, 0.2, 0.1], [0.5, 0.58, 0], [-0.5, 0.58, 0.05], [0, 0.95, 0.02]]) {
    const b = new THREE.Mesh(geo, mat);
    b.position.set(x, y, z);
    b.rotation.y = x * 0.3;
    b.castShadow = b.receiveShadow = true;
    o.add(b);
  }
  return o;
}

/** Sample tubes left on the ground, drawn at twice their true length so that they can be seen. */
export function buildTubes(steel: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const tube = new THREE.CapsuleGeometry(0.03, 0.3, 4, 12).rotateZ(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const o = new THREE.Mesh(tube, steel);
    o.position.set(-3 + 0.55 * (i % 3), 0.04, -0.5 + 0.6 * Math.floor(i / 3) + 0.1 * i);
    o.rotation.y = i * 1.3;
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  }
  return g;
}

const POLE = new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.6 });
const AHEAD = new THREE.MeshStandardMaterial({ color: 0xef6c1f, emissive: 0xef6c1f, emissiveIntensity: 0.55, roughness: 0.6, side: THREE.DoubleSide });
const LATER = new THREE.MeshStandardMaterial({ color: 0xe8e6e0, emissive: 0xe8e6e0, emissiveIntensity: 0.12, roughness: 0.6, side: THREE.DoubleSide });
/** Two poles with flags, `wide` metres apart along z. The next gate to pass is orange. */
export function buildGate(wide: number): { root: THREE.Group; poles: THREE.Group[]; light: (next: boolean) => void } {
  const root = new THREE.Group();
  const flags: THREE.Mesh[] = [];
  const poles = [-1, 1].map((side) => {
    const pole = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.4, 8), POLE);
    stick.position.y = 1.7;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), LATER);
    flag.rotation.y = Math.PI / 2;
    flag.position.set(0, 2.95, side * 0.55);
    pole.add(stick, flag);
    pole.position.z = (side * wide) / 2;
    flags.push(flag);
    root.add(pole);
    return pole;
  });
  return { root, poles, light: (next) => flags.forEach((f) => { f.material = next ? AHEAD : LATER; }) };
}

/** Dust thrown up by wheels. Without air every grain flies its own arc and falls straight back; air stops it early. */
export class Spray {
  private static readonly COUNT = 260;
  private at = new Float32Array(Spray.COUNT * 3);
  private speed = new Float32Array(Spray.COUNT * 3);
  private life = new Float32Array(Spray.COUNT);
  private next = 0;
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  constructor() {
    const g = new THREE.BufferGeometry();
    this.at.fill(-1e6);
    g.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const c = dot.getContext('2d')!;
    const soft = c.createRadialGradient(16, 16, 2, 16, 16, 16);
    soft.addColorStop(0, '#fff');
    soft.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = soft;
    c.fillRect(0, 0, 32, 32);
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dot), size: 0.09, transparent: true, opacity: 0.55, depthWrite: false }));
    this.points.frustumCulled = false;
  }
  throw(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const i = this.next;
    this.next = (i + 1) % Spray.COUNT;
    this.at.set([x, y, z], i * 3);
    this.speed.set([vx, vy, vz], i * 3);
    this.life[i] = 4;
  }
  step(dt: number, g: number, air: boolean, floor: (x: number, z: number) => number) {
    const { at, speed, life } = this;
    for (let i = 0; i < Spray.COUNT; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const k = i * 3;
      if (air) for (let c = 0; c < 3; c++) speed[k + c] *= Math.exp(-1.6 * dt);
      speed[k + 1] -= g * dt;
      for (let c = 0; c < 3; c++) at[k + c] += speed[k + c] * dt;
      if (life[i] <= 0 || at[k + 1] < floor(at[k], at[k + 2])) {
        life[i] = 0;
        at[k + 1] = -1e6;
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
/** Loose soil a drill leaves around its hole, about a metre across. */
export function buildMound(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const g = new THREE.LatheGeometry([[0.05, -0.05], [0.07, 0.1], [0.13, 0.15], [0.24, 0.09], [0.4, 0.02], [0.52, -0.03]].reverse().map(([r, y]) => new THREE.Vector2(r, y)), 40);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (1 + 0.2 * Math.sin(p.getX(i) * 21) * Math.cos(p.getZ(i) * 17)));
  g.computeVertexNormals();
  const o = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }));
  o.receiveShadow = o.castShadow = true;
  o.visible = false;
  return o;
}
