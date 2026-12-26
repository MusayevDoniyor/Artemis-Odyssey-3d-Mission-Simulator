import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { buildOrion, makePlume, materials, type Plume } from '../flight/craft';
import { CAPSULE_RING } from '../hangar/rocket';
import { roomLight, warm, warmBloom } from '../game/warm';
import { behind, MouseLook } from '../game/look';
import { PhotoCamera } from '../game/photo';
import { Quality } from '../game/quality';
import { buildLander } from '../moon/lander';
import { clamp, EARTH } from '../sim/artemis2/constants';
import { ALTITUDE, N, type Docking } from '../sim/dock/docking';
import { LANDER } from '../sim/lunar/lander';
import { createEarthSurfaceScatteringMaterial, createPlanetAtmosphereMaterial } from '../three/planetMaps';
import { buildCupola, loadCapsule, loadStation } from './station';

/** Background scale: one unit is 1,000 km. The craft are drawn in metres with the same viewing direction. */
const U = 1e-6;
const RE = EARTH.radius * U;
const SUN = new THREE.Vector3(-0.42, 0.62, 0.66).normalize();
export type Place = 'dock' | 'iss';
/** `nose`: from the docking ring to the foot of the model. `jets`: thruster pods behind the ring and beside the axis. All in metres. */
const CRAFT = {
  dock: { nose: 8.1, jets: { back: 8, side: 1.9, out: 2.3 } },
  iss: { nose: CAPSULE_RING, jets: { back: 2.5, side: 1.5, out: 2.1 } },
};
/** The window bay hangs here, under the front of the station. */
const CUPOLA = new THREE.Vector3(9, -8, -3);

/** Two craft above Earth, Orion and a lander or a capsule and the station. The camera looks along the orbit, so right on the screen is right for the pilot. */
export class DockScene {
  /** Shifts the picture sideways by this share of the width, to leave room for text. */
  offset = 0;
  /** The view from the docking window instead of from behind. */
  inside = false;
  onGraphicsLost: (() => void) | null = null;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private room: Promise<THREE.Texture>;
  private space = new THREE.Scene();
  private near = new THREE.Scene();
  private spaceCam = new THREE.PerspectiveCamera(44, 1, 0.001, 60);
  private cam = new THREE.PerspectiveCamera(44, 1, 0.2, 2000);
  private earth = new THREE.Group();
  /** What the player flies. */
  private craft = new THREE.Group();
  private cupola: THREE.Group | null = null;
  /** Looking out of the station's window. */
  private aboard = false;
  private jets: Array<{ plume: Plume; axis: number; sign: number }> = [];
  private yaw = 0;
  private pitch = 0.3;
  private zoom = 1;
  private clock = 0;
  private gone = false;
  private size = { w: 0, h: 0 };
  readonly mouse: MouseLook;
  readonly photo: PhotoCamera;
  private quality: Quality;

  constructor(private canvas: HTMLCanvasElement, private place: Place) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
    this.composer.addPass(new RenderPass(this.space, this.spaceCam));
    const pass = new RenderPass(this.near, this.cam);
    pass.clear = false;
    pass.clearDepth = true;
    this.composer.addPass(pass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.35, 0.5, 1.7);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    const sun = new THREE.DirectionalLight(0xfff4e2, 3.3);
    this.quality = new Quality(this.renderer, { composer: this.composer, bloom: this.bloom, sun }, () => this.resize(this.size.w, this.size.h));
    // Sized before the heavy work starts: later the page would have to wait for the graphics card.
    this.resize(canvas.clientWidth, canvas.clientHeight);
    this.room = roomLight(this.renderer);
    this.near.environmentIntensity = 0.22;
    this.buildSpace();
    sun.position.copy(SUN).multiplyScalar(90);
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.05;
    const wide = place === 'iss' ? 64 : 30;
    if (place === 'iss') {
      sun.target.position.x = 14;
      sun.position.x += 14;
      sun.shadow.normalBias = 0.12;
      this.near.add(sun.target);
    }
    Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: 10, far: 180 });
    // Blue light comes up from the sunlit Earth.
    this.near.add(sun, new THREE.HemisphereLight(0x0a0c12, 0x7fa6d8, 1.1), this.craft);
    this.mouse = new MouseLook(canvas);
    this.mouse.onMove = this.onMove;
    let window_ = false;
    this.photo = new PhotoCamera(this.cam, canvas, this.mouse, (on) => {
      if (on) window_ = this.inside;
      this.inside = !on && window_;
      this.quality.sharpen(on);
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', this.onLost);
    window.addEventListener('pagehide', this.release);
    window.addEventListener('pageshow', this.onShow);
  }
  async load(): Promise<void> {
    const m = materials();
    const { nose, jets } = CRAFT[this.place];
    const [model, station] = await Promise.all(this.place === 'iss' ? [loadCapsule(m), loadStation(m)] : [buildOrion(m), null]);
    if (this.gone) return;
    model.position.y = -nose;
    this.craft.add(model);
    // The model's nose points up; here it points at the port.
    this.craft.rotation.z = -Math.PI / 2;
    if (station) {
      this.cupola = buildCupola();
      this.cupola.position.copy(CUPOLA);
      this.cupola.visible = false;
      this.near.add(station, this.cupola);
    } else {
      const lander = buildLander(m).root;
      lander.rotation.z = Math.PI / 2;
      lander.position.x = LANDER.height;
      this.near.add(lander);
    }
    // One thruster pair per direction. Exhaust leaves against the motion.
    for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      for (const side of [-1, 1]) {
        const plume = makePlume(0.07, 2.6, 0xffffff, 0xbfd4ff);
        const out = new THREE.Vector3().setComponent(axis, sign);
        const at = axis === 0 ? new THREE.Vector3(-jets.back - sign * 0.4, side * jets.side, 0.9) : new THREE.Vector3(-jets.back + side * jets.side * 0.74, 0, 0).addScaledVector(out, -jets.out);
        plume.mesh.position.copy(at);
        plume.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out);
        this.near.add(plume.mesh);
        plume.mesh.userData.at = at;
        this.jets.push({ plume, axis, sign });
      }
    }
    this.near.environment = await this.room;
    if (this.gone) return;
    const target = this.composer.readBuffer;
    await Promise.all([warmBloom(this.renderer, this.bloom), warm(this.renderer, target, this.space, this.spaceCam), warm(this.renderer, target, this.near, this.cam)]);
  }
  private buildSpace() {
    const loader = new THREE.TextureLoader();
    const map = (name: string) => {
      const t = loader.load(`/assets/planets/${name}`);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 16;
      return t;
    };
    const ball = new THREE.SphereGeometry(1, 256, 128);
    const shell = (r: number, m: THREE.Material, order: number) => {
      const o = new THREE.Mesh(ball, m);
      o.scale.setScalar(r);
      o.renderOrder = order;
      return o;
    };
    const cloud = map('earth-clouds.png');
    this.earth.add(
      shell(RE, new THREE.MeshStandardMaterial({ map: map('earth.jpg'), roughness: 0.85 }), 0),
      shell(RE * 1.0014, new THREE.MeshStandardMaterial({ map: cloud, alphaMap: cloud, transparent: true, depthWrite: false, roughness: 1 }), 1)
    );
    const veil = createEarthSurfaceScatteringMaterial(0.5);
    const limb = createPlanetAtmosphereMaterial({ dayColor: 0x5aa8ff, twilightColor: 0xff8a4a, intensity: 1, power: 2.4, nightFloor: 0.02 });
    for (const m of [veil, limb]) m.uniforms.uSunDir.value.copy(SUN);
    const air = new THREE.Group();
    air.add(shell(RE * 1.0025, veil, 2), shell(RE * 1.018, limb, 3));
    const world = new THREE.Group();
    world.position.y = -(RE + ALTITUDE * U);
    world.add(this.earth, air);
    const light = new THREE.DirectionalLight(0xfff6ea, 3.2);
    light.position.copy(SUN);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < 3000; i++) {
      const y = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      pos.push(r * Math.cos(a) * 40, y * 40, r * Math.sin(a) * 40);
      const b = 0.04 + 0.5 * Math.pow(rnd(), 9);
      col.push(b, b, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.space.add(world, light, new THREE.Points(g, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true })));
  }

  resize(w: number, h: number) {
    const width = Math.floor(w * this.renderer.getPixelRatio());
    if (w < 2 || h < 2 || (w === this.size.w && h === this.size.h && this.canvas.width === width)) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }
  dispose() {
    this.photo.stop();
    this.mouse.dispose();
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    window.removeEventListener('pagehide', this.release);
    window.removeEventListener('pageshow', this.onShow);
    this.quality.dispose();
    this.composer.dispose();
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

  private onMove = (right: number, down: number) => {
    this.yaw = this.aboard ? this.yaw + right : clamp(this.yaw + right, -2.4, 1.1);
    // Straight down the map of Earth is too coarse to look at from a window.
    this.pitch = this.aboard ? clamp(this.pitch + down, -0.2, 0.75) : clamp(this.pitch + down, -0.7, 1.2);
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.001), 0.5, 2.2);
  };

  update(m: Docking, dt: number, title: boolean) {
    if (this.gone || !this.size.w) return;
    this.clock += dt;
    this.earth.rotation.set(0.6, 0, 0.9 + m.meeting.way * (m.time + this.clock * (title || this.aboard ? 6 : 0)) * N);
    const p = new THREE.Vector3(...m.p);
    this.craft.position.copy(p);
    for (const { plume, axis, sign } of this.jets) {
      plume.mesh.position.copy(p).add(plume.mesh.userData.at as THREE.Vector3);
      plume.set(clamp(m.firing[axis] * sign, 0, 1), 1, this.clock);
    }
    const aboard = !!this.cupola && m.step === 'inside' && !title;
    if (aboard !== this.aboard) {
      this.aboard = aboard;
      this.cupola!.visible = aboard;
      this.yaw = aboard ? 0.5 : 0;
      this.pitch = aboard ? 0.35 : 0.3;
    }
    const window_ = this.inside && !title && !aboard;
    this.craft.visible = !window_;
    if (aboard) {
      this.cam.position.copy(CUPOLA);
      this.cam.lookAt(CUPOLA.clone().sub(new THREE.Vector3(...behind(this.yaw, this.pitch))));
    } else if (window_) {
      this.cam.position.copy(p).add(new THREE.Vector3(0.2, 0, 0));
      this.cam.lookAt(this.cam.position.x + 10, this.cam.position.y, this.cam.position.z);
    } else {
      // From behind and a little to the side, with the port always in the picture.
      const far = title && this.place === 'iss';
      const back = (far ? 52 : title ? 22 : 24 + Math.min(m.gap, 60) * 0.12) * this.zoom * Math.max(1, (1.3 * this.size.h) / this.size.w);
      // Far apart, look along the line between them; close up, look from the side.
      const yaw = title ? 1.05 : clamp(1 - 0.7 * clamp((m.gap - 15) / 45, 0, 1) + this.yaw, -1.4, 1.4);
      const pitch = title ? 0.24 : this.pitch;
      const mid = new THREE.Vector3(far ? 0 : title ? 2 : p.x - 3 + Math.min(m.gap * 0.5, 12), p.y * 0.7, p.z * 0.7);
      this.cam.position.set(...behind(yaw, pitch)).multiplyScalar(back).add(mid).add(new THREE.Vector3(-6, 1, 0));
      this.cam.lookAt(mid);
    }
    const { w, h } = this.size;
    for (const c of [this.cam, this.spaceCam]) {
      c.aspect = w / h;
      c.fov = window_ ? 40 : aboard ? 62 : 44;
      if (this.offset) c.setViewOffset(w, h, -this.offset * w, 0, w, h);
      else c.clearViewOffset();
      c.updateProjectionMatrix();
    }
    this.photo.place(p);
    if (this.photo.on) {
      this.spaceCam.fov = this.cam.fov;
      this.spaceCam.updateProjectionMatrix();
    }
    this.spaceCam.quaternion.copy(this.cam.quaternion);
    this.quality.watch(dt);
    this.composer.render();
    this.photo.drawn();
  }
}
