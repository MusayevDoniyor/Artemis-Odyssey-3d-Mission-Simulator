import * as THREE from 'three';
import { clamp, DEG } from '../sim/artemis2/constants';

/** A small turning globe to choose a landing place on. The picture follows the hand; a click picks. */
export class Globe {
  onPick: (lat: number, lon: number) => void = () => {};
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  private ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private pin: THREE.Group;
  private light = new THREE.DirectionalLight(0xffffff, 2.6);
  private lat = 0;
  private lon = 0;
  private goal: [number, number] | null = null;
  private moved = 0;
  private raf = 0;
  private url = '';
  private watch: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshStandardMaterial({ roughness: 1 }));
    this.pin = new THREE.Group();
    const orange = new THREE.MeshBasicMaterial({ color: 0xef6c1f });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.048, 40), orange);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.012, 20), orange);
    this.pin.add(ring, dot);
    this.scene.add(this.ball, this.pin, this.light, new THREE.AmbientLight(0xffffff, 0.35));
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    this.watch = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      this.renderer.setSize(w, h, false);
      this.cam.aspect = w / h;
      this.cam.updateProjectionMatrix();
    });
    this.watch.observe(canvas);
    this.raf = requestAnimationFrame(this.frame);
  }
  show(url: string) {
    if (url === this.url) return;
    this.url = url;
    new THREE.TextureLoader().load(url, (t) => {
      if (this.url !== url) return t.dispose();
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      this.ball.material.map?.dispose();
      this.ball.material.map = t;
      this.ball.material.needsUpdate = true;
    });
  }
  /** Marks a place and turns it to the front. */
  mark(lat: number, lon: number) {
    this.goal = [lat, lon];
    const p = point(lat, lon, 1.004);
    this.pin.position.copy(p);
    this.pin.lookAt(p.multiplyScalar(2));
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    this.watch.disconnect();
    this.canvas.removeEventListener('pointerdown', this.down);
    this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerup', this.up);
    this.url = '';
    this.ball.geometry.dispose();
    this.ball.material.map?.dispose();
    this.ball.material.dispose();
    this.renderer.dispose();
  }

  private down = (e: PointerEvent) => {
    this.moved = 0;
    this.canvas.setPointerCapture(e.pointerId);
  };
  private move = (e: PointerEvent) => {
    if (!e.buttons) return;
    this.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
    if (this.moved < 4) return;
    this.goal = null;
    const k = 52 / this.canvas.clientHeight;
    this.lon -= (e.movementX * k * 1.6) / Math.max(0.3, Math.cos(this.lat * DEG));
    this.lat = clamp(this.lat + e.movementY * k * 1.6, -88, 88);
  };
  private up = (e: PointerEvent) => {
    if (this.moved >= 4) return;
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.cam);
    const hit = ray.intersectObject(this.ball)[0];
    if (!hit) return;
    const { x, y, z } = hit.point.normalize();
    this.onPick(Math.asin(y) / DEG, Math.atan2(-z, x) / DEG);
  };
  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.goal) {
      const turn = ((this.goal[1] - this.lon + 540) % 360) - 180;
      this.lon += turn * 0.09;
      this.lat += (clamp(this.goal[0], -80, 80) - this.lat) * 0.09;
    }
    this.cam.position.copy(point(this.lat, this.lon, 4.1));
    this.cam.lookAt(0, 0, 0);
    this.light.position.copy(point(clamp(this.lat + 25, -89, 89), this.lon - 48, 5));
    this.renderer.render(this.scene, this.cam);
  };
}
function point(lat: number, lon: number, r: number): THREE.Vector3 {
  const c = Math.cos(lat * DEG) * r;
  return new THREE.Vector3(Math.cos(lon * DEG) * c, Math.sin(lat * DEG) * r, -Math.sin(lon * DEG) * c);
}
