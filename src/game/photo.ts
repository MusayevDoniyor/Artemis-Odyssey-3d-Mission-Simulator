import { codeOf } from './keys';
import * as THREE from 'three';
import { behind, type MouseLook } from './look';

const MOVES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Hands a picture to the browser's downloads. */
export function savePicture(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}.png`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Lets the player fly the camera around a paused scene and keep a picture of it. */
export class PhotoCamera {
  on = false;
  /** Pictures kept since the camera was opened. */
  taken = 0;
  private fresh = false;
  private shutter = false;
  private last = 0;
  private keys = new Set<string>();
  private at = new THREE.Vector3();
  private up = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private heading = 0;
  private tilt = 0;
  private lens = 1;
  private room = 0;
  private before = { fov: 0, look: null as MouseLook['onMove'] | null };

  /** `turned` tells the scene to show things that are hidden from first-person views. */
  constructor(private cam: THREE.PerspectiveCamera, private canvas: HTMLCanvasElement, private mouse: MouseLook, private turned: (on: boolean) => void = () => {}) {}

  start = () => {
    if (this.on) return;
    this.on = this.fresh = true;
    this.taken = 0;
    this.lens = 1;
    this.heading = 0;
    this.keys.clear();
    this.before = { fov: this.cam.fov, look: this.mouse.onMove };
    this.mouse.onMove = (right, down) => {
      this.heading += right * this.lens;
      this.tilt = clamp(this.tilt + down * this.lens, -1.5, 1.5);
    };
    this.turned(true);
    // Before the keys and the wheel of the game itself.
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
  };
  stop = () => {
    if (!this.on) return;
    this.on = this.shutter = false;
    this.mouse.onMove = this.before.look!;
    this.mouse.release();
    this.cam.fov = this.before.fov;
    this.cam.updateProjectionMatrix();
    this.turned(false);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('wheel', this.onWheel, true);
  };
  /** Keeps the next picture that is drawn. */
  shoot = () => { this.shutter = true; };

  /** Call after the scene has placed its camera. `floor` is the lowest height allowed at a point. */
  place(target: THREE.Vector3, floor: (x: number, z: number) => number = () => -Infinity) {
    if (!this.on) return;
    const { cam, at, up, ahead } = this;
    const now = performance.now();
    if (this.fresh) {
      this.fresh = false;
      this.last = now;
      at.copy(cam.position);
      up.copy(cam.up).normalize();
      const look = cam.getWorldDirection(new THREE.Vector3());
      this.tilt = -Math.asin(clamp(look.dot(up), -1, 1));
      ahead.copy(look).addScaledVector(up, -look.dot(up));
      // Looking straight along the upright axis leaves no way ahead, so the top of the picture is used.
      if (ahead.length() < 0.02) ahead.set(0, 1, 0).applyQuaternion(cam.quaternion).addScaledVector(up, -ahead.dot(up));
      ahead.normalize();
      this.room = Math.max(60, at.distanceTo(target) * 4);
    }
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const right = new THREE.Vector3().crossVectors(ahead, up);
    const way = (x: number, y: number, z: number) => new THREE.Vector3().addScaledVector(ahead, x).addScaledVector(up, y).addScaledVector(right, z);
    const [x, y, z] = behind(this.heading, this.tilt);
    const look = way(-x, -y, -z);
    const side = way(-Math.sin(this.heading), 0, Math.cos(this.heading));
    const on = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    // Slow beside the subject, fast far away from it.
    const step = dt * clamp(at.distanceTo(target) * 0.6, 1.2, 120);
    at.addScaledVector(look, step * (on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown')))
      .addScaledVector(side, step * (on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft')))
      .addScaledVector(up, step * (on('KeyR') - on('KeyF')));
    const away = at.clone().sub(target);
    if (away.length() > this.room) at.copy(target).add(away.setLength(this.room));
    at.y = Math.max(at.y, floor(at.x, at.z));
    cam.position.copy(at);
    cam.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(at, at.clone().add(look), up));
    cam.fov = this.before.fov * this.lens;
    cam.updateProjectionMatrix();
  }
  /** Call right after the picture was drawn: a canvas is only readable then. */
  drawn() {
    if (!this.shutter) return;
    this.shutter = false;
    this.canvas.toBlob((blob) => {
      if (!blob) return;
      this.taken++;
      savePicture(blob, `Artemis Odyssey ${new Date().toISOString().slice(0, 19)}`);
    });
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = codeOf(e);
    if (k === 'Space' || MOVES.includes(k)) e.preventDefault();
    e.stopImmediatePropagation();
    if (MOVES.includes(k)) this.keys.add(k);
    if (e.repeat) return;
    if (k === 'Space') this.shoot();
    else if (k === 'Escape' || k === 'KeyP') this.stop();
    else if (k.startsWith('Shift')) this.mouse.toggle();
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(codeOf(e));
    // Space on a focused button would also press it.
    if (e.code === 'Space') e.preventDefault();
  };
  private onBlur = () => this.keys.clear();
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    this.lens = clamp(this.lens * Math.exp(e.deltaY * 0.001), 0.25, 1.5);
  };
}
