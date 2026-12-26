import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import type { Livery } from '../hangar/livery';
import { sign } from '../hangar/paint';

/** NASA's Z-2 suit is one stiff piece. Bones are fitted to its measured shape so that it can walk. */
const BONES: Array<{ name: string; parent: number; at: [number, number, number] }> = [
  { name: 'body', parent: -1, at: [0, 0.85, 0.02] },
  { name: 'thighL', parent: 0, at: [0.14, 0.8, 0.02] },
  { name: 'shinL', parent: 1, at: [0.14, 0.44, 0.04] },
  { name: 'thighR', parent: 0, at: [-0.14, 0.8, 0.02] },
  { name: 'shinR', parent: 3, at: [-0.14, 0.44, 0.04] },
  { name: 'armL', parent: 0, at: [0.27, 1.48, -0.02] },
  { name: 'armR', parent: 0, at: [-0.27, 1.48, -0.02] },
];
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Shares of the seven bones at a point of the suit. */
function shares(x: number, y: number, z: number): number[] {
  const left = smooth(-0.03, 0.03, x);
  const leg = 1 - smooth(0.7, 0.88, y);
  const shin = 1 - smooth(0.34, 0.52, y);
  const arm = smooth(0.23, 0.3, Math.abs(x)) * smooth(0.92, 1.02, y) * (1 - smooth(1.5, 1.62, y)) * smooth(-0.2, -0.1, z);
  const thigh = leg * (1 - shin);
  const low = leg * shin;
  return [(1 - leg) * (1 - arm), thigh * left, low * left, thigh * (1 - left), low * (1 - left), (1 - leg) * arm * left, (1 - leg) * arm * (1 - left)];
}

/** The one mesh of NASA's model. */
export function suitMesh(source: THREE.Object3D): THREE.Mesh {
  let found: THREE.Mesh | null = null;
  source.traverse((o) => { if (o instanceof THREE.Mesh) found ??= o; });
  if (!found) throw new Error('The suit model is empty');
  return found;
}
/** Signs on the upper body: part in the hangar, middle and size, bearing it faces, and what it shows. */
const SIGNS: Array<{ part: string; at: [number, number, number]; w: number; h: number; turn: number; what: Parameters<typeof sign>[4] }> = [
  { part: 'pack', at: [0, 1.42, -0.4], w: 0.3, h: 0.25, turn: Math.PI, what: { flag: true, text: true } },
  { part: 'chest', at: [0, 1.48, 0.2], w: 0.22, h: 0.05, turn: 0, what: { text: true } },
];
/** Flag patch on the left shoulder of NASA's model: its top corner beside the pole and its edges, in pixels of the picture. */
const PATCH = { size: 1024, at: [58, 653.2], across: [9, 37.5], down: [-26.8, 5.8] };
function shoulder(g: THREE.BufferGeometry, look: Livery): THREE.Mesh | null {
  const paint = sign(look, 0.141, 0.1, 0, { flag: true, back: 0xd9d6cc });
  if (!paint) return null;
  const uv = g.getAttribute('uv');
  const index = g.getIndex()!;
  const along = (x: number, y: number, [a, b]: number[]) => (x * a + y * b) / (a * a + b * b);
  const place = Array.from({ length: uv.count }, (_, i) => {
    const [x, y] = [uv.getX(i) * PATCH.size - PATCH.at[0], uv.getY(i) * PATCH.size - PATCH.at[1]];
    return [along(x, y, PATCH.across), along(x, y, PATCH.down)];
  });
  const inside = (i: number) => place[i].every((v) => v > -0.08 && v < 1.08);
  const list: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (t.every(inside)) list.push(...t);
  }
  const patch = new THREE.BufferGeometry();
  patch.setAttribute('position', g.getAttribute('position'));
  patch.setAttribute('normal', g.getAttribute('normal'));
  patch.setAttribute('uv', new THREE.Float32BufferAttribute(place.flatMap(([x, y]) => [x, 1 - y]), 2));
  patch.setIndex(list);
  // Only its own corners, so that it is measured as the small thing it is.
  const o = new THREE.Mesh(patch.toNonIndexed(), paint);
  o.userData = { on: 'armsL' };
  return o;
}
/** A copy of the suit in the player's colour with their flag and words printed on the cloth. */
export function dressSuit(source: THREE.Object3D, look: Livery): THREE.Group {
  const plain = suitMesh(source);
  const cloth = (plain.material as THREE.MeshStandardMaterial).clone();
  if (look.body >= 0) cloth.color.setHex(look.body);
  const body = new THREE.Mesh(plain.geometry, cloth);
  const root = new THREE.Group();
  root.add(body);
  const pos = plain.geometry.getAttribute('position');
  const index = plain.geometry.getIndex()!;
  for (const s of SIGNS) {
    const paint = sign(look, s.w, s.h, look.body >= 0 ? look.body : 0xefeee9, s.what);
    if (!paint) continue;
    // Only the cloth under the sign has to be cut to its shape.
    const reach = Math.max(s.w, s.h) + 0.05;
    const near = (i: number) => Math.abs(pos.getX(i) - s.at[0]) < reach && Math.abs(pos.getY(i) - s.at[1]) < reach && Math.abs(pos.getZ(i) - s.at[2]) < reach;
    const list: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (t.some(near)) list.push(...t);
    }
    const patch = new THREE.BufferGeometry();
    patch.setAttribute('position', pos);
    patch.setAttribute('normal', plain.geometry.getAttribute('normal'));
    patch.setIndex(list);
    const o = new THREE.Mesh(new DecalGeometry(new THREE.Mesh(patch), new THREE.Vector3(...s.at), new THREE.Euler(0, s.turn, 0), new THREE.Vector3(s.w, s.h, 0.2)), paint);
    o.userData = { on: s.part };
    root.add(o);
  }
  const flag = shoulder(plain.geometry, look);
  if (flag) root.add(flag);
  root.traverse((o) => { if (o instanceof THREE.Mesh) o.receiveShadow = true; });
  body.castShadow = true;
  return root;
}

export interface Suit {
  root: THREE.Group;
  /** `stride` is the distance walked, `pace` 0 to 1, `air` 0 to 1 while hopping, `dig` 0 to 1 while bending to the ground. */
  pose(stride: number, pace: number, air: number, dig: number, clock: number): void;
}
/** A copy of a shape whose points know how much each bone pulls them. */
function skinned(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = shape.clone();
  const pos = geometry.getAttribute('position');
  const index = new Uint16Array(pos.count * 4);
  const weight = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const top = shares(pos.getX(i), pos.getY(i), pos.getZ(i)).map((w, b) => [w, b]).sort((a, b) => b[0] - a[0]).slice(0, 4);
    const sum = top.reduce((s, [w]) => s + w, 0);
    top.forEach(([w, b], k) => {
      index[i * 4 + k] = b;
      weight[i * 4 + k] = w / sum;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  return geometry;
}
/** Makes a dressed suit walk. The signs bend with the cloth under them. */
export function rigSuit(source: THREE.Object3D): Suit {
  const bones = BONES.map(({ name, parent, at }) => {
    const b = new THREE.Bone();
    b.name = name;
    const from = parent < 0 ? [0, 0, 0] : BONES[parent].at;
    b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    return b;
  });
  BONES.forEach(({ parent }, i) => { if (parent >= 0) bones[parent].add(bones[i]); });
  const root = new THREE.Group();
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  source.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mesh = new THREE.SkinnedMesh(skinned(o.geometry), o.material);
    mesh.castShadow = o.castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.bind(skeleton, new THREE.Matrix4());
    root.add(mesh);
  });
  const [body, thighL, shinL, thighR, shinR, armL, armR] = bones;
  return {
    root,
    pose(stride, pace, air, dig, clock) {
      // On the Moon a stride is long and slow: one full cycle takes about 2.4 metres.
      const a = (stride / 2.4) * Math.PI * 2;
      const s = Math.sin(a) * pace * (1 - air);
      thighL.rotation.x = -0.55 * s - 0.35 * air;
      thighR.rotation.x = 0.55 * s - 0.15 * air;
      // A knee bends while its leg swings forward.
      shinL.rotation.x = 0.75 * Math.max(0, Math.cos(a)) * pace * (1 - air) + 0.6 * air;
      shinR.rotation.x = 0.75 * Math.max(0, -Math.cos(a)) * pace * (1 - air) + 0.35 * air;
      armL.rotation.x = 0.3 * s - 0.3 * air;
      armR.rotation.x = -0.3 * s - 0.3 * air;
      body.rotation.x = 0.13 * pace;
      body.position.y = BONES[0].at[1] + Math.abs(Math.cos(a)) * 0.05 * pace;
      if (!dig) return;
      // Knees bent, body forward, both arms working at the ground.
      body.rotation.x += 0.62 * dig;
      body.position.y -= 0.16 * dig;
      thighL.rotation.x -= 1.1 * dig;
      thighR.rotation.x -= dig;
      shinL.rotation.x += 0.95 * dig;
      shinR.rotation.x += 0.95 * dig;
      armL.rotation.x -= (0.5 + 0.12 * Math.sin(clock * 9)) * dig;
      armR.rotation.x -= (0.5 - 0.12 * Math.sin(clock * 9)) * dig;
    },
  };
}
