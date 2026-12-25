import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * Compiles the shaders of a scene in the background, so its first picture does not freeze the page.
 * `target` is where the scene will be drawn: the shaders differ from those that draw straight to the screen.
 */
export async function warm(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, scene: THREE.Object3D, camera: THREE.Camera): Promise<void> {
  renderer.setRenderTarget(target);
  renderer.compile(scene, camera);
  renderer.setRenderTarget(null);
  // compileAsync() would wait for one shader per material, but a shared material can have several.
  while (renderer.info.programs?.some((p) => !(p as unknown as { isReady(): boolean }).isReady())) await new Promise((next) => setTimeout(next, 20));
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
