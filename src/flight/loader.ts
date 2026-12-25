import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

let shared: GLTFLoader | null = null;

/** GLTF loader with the self-hosted Draco decoder. */
export function getSharedGLTFLoader(): GLTFLoader {
  if (!shared) {
    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/');
    shared = new GLTFLoader();
    shared.setDRACOLoader(draco);
  }
  return shared;
}
