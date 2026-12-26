import * as THREE from 'three';
import { fuse } from '../flight/craft';
import { getSharedGLTFLoader } from '../flight/loader';

/** NASA's model is not in metres: its landing gear spans 6.42 units, the real one 9.4 m. */
const SCALE = 9.4 / 6.42;
const PORCH = ['pCube3', 'pCylinde11', 'pCylinder2', 'polySurfa1'];
const BASE = ['pCylinder1', 'pCylinder3', 'pPlane1', 'pPlane2'];
const DISHES = ['group51', 'group61', 'polySurfa2', 'polySurfa3', 'polySurfa4', 'pCone6', 'pCone7', 'pCube28', 'pCube29', 'pPipe1'];
/** What stayed on the Moon. */
const LOWER = new Set(['engine', 'base', 'legs', 'porch']);

function partOf(top: string, box: THREE.Box3): string {
  const wide = Math.max(box.max.x, box.max.z);
  if (PORCH.includes(top)) return 'porch';
  if (BASE.includes(top)) return 'base';
  if (DISHES.includes(top)) return 'dishes';
  if (top === 'group31') return wide > 2.5 ? 'legs' : 'base';
  if (top === 'group13') return box.min.y > 2 ? 'jets' : wide < 0.6 ? 'engine' : 'base';
  // Struts and shields under the thrusters stand on the lower half.
  return box.min.y < 2.4 && box.max.y < 2.95 ? 'base' : 'cabin';
}
/** The Apollo lunar module by NASA, feet at y = 0 and the ladder toward +z. `lower` leaves out the half that flew home. */
export async function loadApollo(lower: boolean): Promise<THREE.Group> {
  const { scene } = await getSharedGLTFLoader().loadAsync('/assets/crafts/apollo_lunar_module.glb');
  const root = new THREE.Group();
  scene.updateMatrixWorld(true);
  const found: THREE.Mesh[] = [];
  scene.traverse((o) => { if (o instanceof THREE.Mesh) found.push(o); });
  for (const o of found) {
    const names: string[] = [];
    for (let p: THREE.Object3D | null = o; p; p = p.parent) names.push(p.name);
    const box = new THREE.Box3().setFromObject(o);
    const top = names.map((n) => (n.startsWith('group') ? n.slice(0, 7) : n)).find((n) => n.startsWith('group') || PORCH.includes(n) || BASE.includes(n) || DISHES.includes(n)) ?? '';
    const part = partOf(top, box);
    if (lower && !LOWER.has(part)) continue;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const piece = new THREE.Mesh(g, o.material);
    piece.castShadow = piece.receiveShadow = true;
    piece.userData.part = part;
    root.add(piece);
  }
  // NASA's colour is a flat yellow; the real film shone like metal.
  for (const { material } of root.children as THREE.Mesh[]) {
    if (!(material instanceof THREE.MeshStandardMaterial) || !/^blinn[19]SG/.test(material.name)) continue;
    material.metalness = 0.75;
    material.flatShading = true;
    material.color.set(0xc08a3a);
  }
  fuse(root);
  for (const o of root.children) {
    o.scale.setScalar(SCALE);
    o.position.y = -0.1 * SCALE;
  }
  return root;
}
