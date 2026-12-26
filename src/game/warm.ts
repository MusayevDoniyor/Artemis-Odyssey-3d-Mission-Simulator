import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

interface Program {
  /** Zero once its last material is gone. */
  usedTimes: number;
  isReady(): boolean;
  getUniforms(): unknown;
}
const pause = () => new Promise((next) => setTimeout(next));

/**
 * Compiles the shaders of a scene in the background, so its first picture does not freeze the page.
 * `target` is where the scene will be drawn: the shaders differ from those that draw straight to the screen.
 */
export async function warm(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, scene: THREE.Object3D, camera: THREE.Camera): Promise<void> {
  renderer.setRenderTarget(target);
  renderer.compile(scene, camera);
  renderer.setRenderTarget(null);
  // compileAsync() would wait for one shader per material, but a shared material can have several.
  const programs = [...(renderer.info.programs ?? [])] as unknown as Program[];
  while (programs.some((p) => p.usedTimes > 0 && !p.isReady())) await pause();
  // The first use of a shader asks the graphics card about it and waits for everything drawn so far.
  // Asked now, before anything is drawn and with pauses in between, the answers come at once.
  for (const p of programs) {
    if (p.usedTimes > 0) p.getUniforms();
    await pause();
  }
}

/** The same for the glow around bright lights. */
export function warmBloom(renderer: THREE.WebGLRenderer, bloom: UnrealBloomPass): Promise<void> {
  const quads = new THREE.Group();
  // These passes draw a bare triangle: normals would lead to other shaders.
  const shape = new THREE.PlaneGeometry().deleteAttribute('normal');
  for (const m of [bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial]) quads.add(new THREE.Mesh(shape, m));
  return warm(renderer, bloom.renderTargetBright, quads, new THREE.OrthographicCamera());
}

/** Soft studio light for metal and glass. */
export async function roomLight(renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const room = new RoomEnvironment();
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  await warm(renderer, target, room, new THREE.PerspectiveCamera());
  target.dispose();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(room, 0.04);
  pmrem.dispose();
  room.dispose();
  return texture;
}
