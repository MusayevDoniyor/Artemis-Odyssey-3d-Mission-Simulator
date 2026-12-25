import * as THREE from 'three';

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

export interface Suit {
  root: THREE.Group;
  /** `stride` is the distance walked, `pace` 0 to 1, `air` 0 to 1 while hopping, `dig` 0 to 1 while bending to the ground. */
  pose(stride: number, pace: number, air: number, dig: number, clock: number): void;
}
export function rigSuit(source: THREE.Object3D): Suit {
  let found: THREE.Mesh | null = null;
  source.traverse((o) => { if (o instanceof THREE.Mesh) found ??= o; });
  const stiff = found as THREE.Mesh | null;
  if (!stiff) throw new Error('The suit model is empty');
  const geometry = stiff.geometry.clone() as THREE.BufferGeometry;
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
  const bones = BONES.map(({ name, parent, at }) => {
    const b = new THREE.Bone();
    b.name = name;
    const from = parent < 0 ? [0, 0, 0] : BONES[parent].at;
    b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    return b;
  });
  BONES.forEach(({ parent }, i) => { if (parent >= 0) bones[parent].add(bones[i]); });
  const mesh = new THREE.SkinnedMesh(geometry, stiff.material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  const root = new THREE.Group();
  root.add(mesh);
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
