import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { behind, MouseLook } from '../game/look';
import { Quality } from '../game/quality';
import type { Exhibit, Part } from './exhibits';

export interface Label {
  id: string;
  name: string;
  x: number;
  y: number;
  /** End of the line on the part itself. */
  px: number;
  py: number;
}
interface Piece {
  part: Part;
  object: THREE.Object3D;
  home: THREE.Vector3;
  /** Way out in the space of the parent. */
  away: THREE.Vector3;
}
const FLOOR = new THREE.Color(0x15171a);

/** One model on a lit floor that can be turned, taken apart and pointed at. */
/** Looks straight at the side of a model that faces +z. */
const FRONT = -Math.PI / 2;
const START = FRONT - 0.55;

export class HangarScene {
  onPick: (id: string | null) => void = () => {};
  onGraphicsLost: (() => void) | null = null;
  private near = false;
  /** Steps up to the painted side and stands still while the player works on it. */
  set close(on: boolean) {
    if (on === this.near) return;
    this.near = on;
    // A rocket is tall and thin; a rover or a suit already fills the picture.
    this.zoom = on && this.whole.max.y > 8 ? 0.5 : 1;
    if (on) this.heading = FRONT - 0.3;
  }
  /** 0 is whole, 1 is fully apart. */
  open = 0;
  readonly mouse: MouseLook;
  private quality: Quality;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(34, 1, 0.1, 4000);
  private sun = new THREE.DirectionalLight(0xfff4e6, 2.6);
  /** Light from behind, so that dark parts stand out from the dark room. */
  private rim = new THREE.DirectionalLight(0xcfe0ff, 3.2);
  private floor: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  private holder = new THREE.Group();
  private person: THREE.Object3D | null = null;
  private compare = false;
  private exhibit: Exhibit | null = null;
  private pieces: Piece[] = [];
  private whole = new THREE.Box3();
  private apart = new THREE.Box3();
  private marked: string | null = null;
  private dimmed = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private ghost = new THREE.MeshBasicMaterial({ color: 0x8d9299, transparent: true, opacity: 0.09, depthWrite: false });
  private shown = 0;
  private heading = START;
  private pitch = 0.08;
  private zoom = 1;
  private idle = 0;
  /** Pictures to wait after a new model. */
  private settling = 0;
  private moved = 0;
  private raf = 0;
  private last = 0;
  private gone = false;
  private size = { w: 0, h: 0 };
  /** Room kept free for panels, in pixels. */
  private room = { left: 0, right: 0, top: 0, bottom: 0 };

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.quality = new Quality(this.renderer, { sun: this.sun }, () => this.resize(this.size.w, this.size.h));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    this.scene.environmentIntensity = 0.62;
    pmrem.dispose();
    this.scene.background = new THREE.Color(0x0b0c0e);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uC: { value: FLOOR }, uR: { value: 10 }, uStep: { value: 1 } },
      vertexShader: 'varying vec2 vP; uniform float uR; void main(){ vP = position.xy * uR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // Lines one metre apart for small things and ten for large ones.
      fragmentShader: `uniform vec3 uC; uniform float uR, uStep; varying vec2 vP;
        void main(){ vec2 g = abs(fract(vP / uStep - 0.5) - 0.5) * uStep / fwidth(vP); float l = 1.0 - min(min(g.x, g.y), 1.0);
          float f = smoothstep(1.0, 0.25, length(vP) / uR); gl_FragColor = vec4(uC + l * 0.07, f); }`,
    }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.01;
    this.scene.add(this.sun, this.sun.target, this.rim, this.holder, this.floor);
    this.mouse = new MouseLook(canvas);
    this.mouse.onMove = (right, down) => {
      this.moved += Math.abs(right) + Math.abs(down);
      this.idle = 0;
      this.heading += right;
      this.pitch = THREE.MathUtils.clamp(this.pitch + down, -0.05, 1.3);
    };
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('click', this.onClick);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', this.onLost);
    window.addEventListener('pagehide', this.release);
    window.addEventListener('pageshow', this.onShow);
    this.raf = requestAnimationFrame(this.frame);
  }
  setPerson(suit: THREE.Object3D) {
    this.person = suit.clone();
    this.person.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    this.scene.add(this.person);
  }
  /** Puts a model on the floor. `scale` shows a person beside it, `same` keeps the view: it is the last model with a change. */
  show(e: Exhibit, scale: boolean, same = false) {
    this.mark(null);
    this.settling = 5;
    if (this.exhibit) this.holder.remove(this.exhibit.root);
    this.exhibit = e;
    this.holder.add(e.root);
    // Measured on the floor, not at the height of the last model.
    this.holder.position.y = 0;
    this.holder.updateMatrixWorld(true);
    this.pieces = [];
    this.whole.setFromObject(e.root);
    this.apart.copy(this.whole);
    const mid = this.whole.getCenter(new THREE.Vector3());
    for (const part of e.parts) {
      for (const object of part.objects) {
        const box = new THREE.Box3().setFromObject(object);
        const c = box.getCenter(new THREE.Vector3());
        const out = new THREE.Vector3(c.x - mid.x, 0, c.z - mid.z);
        const { away } = part;
        if (out.length() > 1e-3) out.normalize();
        const move = out.multiplyScalar(away.out ?? 0).add(new THREE.Vector3(away.x ?? 0, away.up ?? 0, away.z ?? 0));
        this.apart.union(box.translate(move));
        const inverse = new THREE.Matrix4().copy(object.parent!.matrixWorld).invert();
        // A direction in world space, brought into the parent's space.
        const local = move.clone().applyMatrix4(inverse).sub(new THREE.Vector3().applyMatrix4(inverse));
        this.pieces.push({ part, object, home: object.position.clone(), away: local });
      }
    }
    const size = this.whole.getSize(new THREE.Vector3());
    const far = Math.max(size.x, size.y, size.z);
    this.floor.scale.setScalar(far * 1.6);
    this.floor.material.uniforms.uR.value = far * 1.6;
    this.floor.material.uniforms.uStep.value = far > 25 ? 10 : 1;
    if (this.person) {
      // Beside something small a person would fill the picture.
      this.compare = scale && far > 1.6;
      this.person.position.set(this.whole.max.x + Math.min(3, 0.8 + size.x * 0.12), 0, this.whole.max.z * 0.4);
      this.person.rotation.y = 0.5;
    }
    const reach = far * 1.3;
    this.rim.position.set(0.9 * reach, reach * 0.7, -reach);
    this.sun.position.set(-0.55 * reach, reach * 1.1, 0.8 * reach);
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: reach * 4 });
    this.sun.shadow.normalBias = far * 0.0012;
    this.sun.shadow.camera.updateProjectionMatrix();
    if (same) return;
    this.near = false;
    this.shown = this.open;
    this.idle = 0;
    this.zoom = 1;
    this.heading = START;
    this.pitch = e.above ? 0.36 : 0.08;
  }
  /** Lights one part and fades the rest. */
  mark(id: string | null) {
    if (id === this.marked) return;
    for (const [o, m] of this.dimmed) o.material = m;
    this.dimmed.clear();
    this.marked = id;
    if (!id || !this.exhibit) return;
    const keep = new Set<THREE.Object3D>();
    this.exhibit.parts.find((p) => p.id === id)?.objects.forEach((o) => o.traverse((c) => keep.add(c)));
    // A part inside another part's branch keeps its own identity.
    const other = (o: THREE.Object3D): boolean => {
      for (let x: THREE.Object3D | null = o; x; x = x.parent) if (x.userData.part) return x.userData.part !== id;
      return true;
    };
    this.exhibit.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || (keep.has(o) && !other(o))) return;
      this.dimmed.set(o, o.material);
      o.material = Array.isArray(o.material) ? o.material.map(() => this.ghost) : this.ghost;
    });
  }
  /** What is on the screen now, as a PNG file. */
  picture(): Promise<Blob | null> {
    // A canvas is only readable right after it was drawn.
    this.renderer.render(this.scene, this.cam);
    return new Promise((done) => this.canvas.toBlob(done));
  }
  setRoom(left: number, right: number, top: number, bottom: number) {
    this.room = { left, right, top, bottom };
  }
  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
  }
  /** Names beside the parts, spread out so that none covers another. */
  labels(): Label[] {
    if (!this.exhibit || this.shown < 0.35) return [];
    const { w } = this.size;
    const list = this.exhibit.parts.map((p) => {
      const box = new THREE.Box3();
      for (const o of p.objects) if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.ShaderMaterial)) box.expandByObject(o);
      const c = box.getCenter(new THREE.Vector3());
      const side = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0);
      const half = this.exhibit!.columns ? box.getSize(new THREE.Vector3()).x / 2 : 0;
      const v = c.addScaledVector(side, half).project(this.cam);
      const px = ((v.x + 1) / 2) * w;
      const py = ((1 - v.y) / 2) * this.size.h;
      return { id: p.id, name: p.name, px, py, x: 0, y: py };
    }).sort((a, b) => a.py - b.py);
    if (this.exhibit.columns) {
      // Each name stands just right of its part; parts of one column share a list.
      const lows = new Map<number, number>();
      for (const l of list) {
        const key = Math.round((this.exhibit.parts.find((p) => p.id === l.id)!.away.x ?? 0));
        l.x = l.px + 14;
        l.y = Math.max(l.py, (lows.get(key) ?? 0) + (w < 600 ? 19 : 30));
        lows.set(key, l.y);
      }
      return list;
    }
    // Of two neighbours, the one further right gets its name on the right.
    for (let i = 0; i + 1 < list.length; i += 2) if (list[i].px < list[i + 1].px - 12) [list[i], list[i + 1]] = [list[i + 1], list[i]];
    const mid = this.room.left + (w - this.room.left - this.room.right) / 2;
    const span = Math.min(230, (w - this.room.left - this.room.right) * 0.32);
    const [top, bottom] = [this.room.top + 6, this.size.h - this.room.bottom - 30];
    for (const side of [1, -1]) {
      const mine = list.filter((_, i) => (i % 2 ? -1 : 1) === side);
      mine.forEach((l, i) => {
        l.x = mid + side * span;
        l.y = Math.max(l.py, i ? mine[i - 1].y + 34 : top);
      });
      for (let i = mine.length - 1, low = bottom; i >= 0; i--, low -= 34) {
        if (mine[i].y <= low) low = mine[i].y;
        else mine[i].y = low;
      }
    }
    return list;
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    this.quality.dispose();
    this.mouse.dispose();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    window.removeEventListener('pagehide', this.release);
    window.removeEventListener('pageshow', this.onShow);
    this.release();
  }
  private onShow = (e: PageTransitionEvent) => {
    if (e.persisted) window.location.reload();
  };
  private onLost = () => {
    if (this.gone) return;
    this.gone = true;
    this.onGraphicsLost?.();
  };
  private release = () => {
    this.gone = true;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  };
  private onDown = () => { this.moved = 0; };
  private onClick = (e: MouseEvent) => {
    if (this.moved > 0.03 || !this.exhibit) return;
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.cam);
    const hit = ray.intersectObject(this.exhibit.root, true).find((h) => h.object.visible && !(h.object instanceof THREE.Mesh && h.object.material instanceof THREE.ShaderMaterial));
    let id: string | null = null;
    for (let o = hit?.object ?? null; o && !id; o = o.parent) id = o.userData.part ?? null;
    this.onPick(id);
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(e.deltaY * 0.001), 0.12, 1.8);
    this.idle = 0;
  };
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.gone) return;
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    this.idle += dt;
    const columns = !!this.exhibit?.columns && this.open > 0.5;
    if (columns && this.idle > 0.5) this.heading += (FRONT - 0.12 - this.heading) * (1 - Math.exp(-3 * dt));
    else if (this.idle > 4 && !this.marked && !this.near) this.heading -= dt * 0.12 * Math.min(1, this.idle - 4);
    this.shown += (this.open - this.shown) * (1 - Math.exp(-5 * dt));
    const k = this.shown * this.shown * (3 - 2 * this.shown);
    for (const p of this.pieces) p.object.position.copy(p.home).addScaledVector(p.away, k);
    if (this.person) this.person.visible = this.compare && k < 0.1;
    const { w, h } = this.size;
    if (!this.exhibit || !w) return;
    const box = new THREE.Box3(this.whole.min.clone().lerp(this.apart.min, k), this.whole.max.clone().lerp(this.apart.max, k));
    // The floor stays where the model stood; pieces that hang below it lift the whole.
    this.holder.position.y = Math.max(0, -box.min.y);
    const c = box.getCenter(new THREE.Vector3());
    c.y += this.holder.position.y;
    const s = box.getSize(new THREE.Vector3());
    const free = { w: Math.max(80, w - this.room.left - this.room.right), h: Math.max(80, h - this.room.top - this.room.bottom) };
    const tan = Math.tan((this.cam.fov * Math.PI) / 360);
    const broad = columns ? s.x * (w < 600 ? 1.6 : 1.2) : Math.hypot(s.x, s.z);
    const tall = s.y * Math.cos(this.pitch) + (columns ? s.z : broad) * Math.abs(Math.sin(this.pitch));
    const reach = Math.max((tall / 2) * (h / free.h), (broad / 2) * (h / free.w)) / tan * 1.12 + (columns ? s.z : broad) / 2;
    const far = reach * this.zoom;
    this.cam.position.set(...behind(this.heading, this.pitch)).multiplyScalar(far).add(c);
    this.cam.position.y = Math.max(this.cam.position.y, 0.15);
    this.cam.lookAt(c);
    this.cam.near = far * 0.02;
    this.cam.far = far * 8;
    this.cam.aspect = w / h;
    this.cam.setViewOffset(w, h, (this.room.right - this.room.left) / 2, (this.room.bottom - this.room.top) / 2, w, h);
    this.cam.updateProjectionMatrix();
    // The pause while a model is built says nothing about how fast the picture is drawn.
    this.quality.watch(this.settling > 0 ? 0 : dt);
    this.settling = Math.max(0, this.settling - 1);
    this.renderer.render(this.scene, this.cam);
  };
}
