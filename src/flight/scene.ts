import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { clamp, DEG, EARTH, MOON } from '../sim/artemis2/constants';
import { RECOVERY_RANGE } from '../sim/artemis2/entry';
import { engineFor, moonRange, planDeltaV } from '../sim/artemis2/flight';
import { moonPosition } from '../sim/artemis2/gravity';
import type { LossCause, Mission } from '../sim/artemis2/mission';
import {
  createEarthNightMaterial, createEarthSurfaceScatteringMaterial, createPlanetAtmosphereMaterial,
} from '../three/planetMaps';
import { behind, MouseLook } from '../game/look';
import { PhotoCamera } from '../game/photo';
import { Quality } from '../game/quality';
import { settings } from '../game/settings';
import { roomLight, warm, warmBloom } from '../game/warm';
import { SUN_ANGLE } from './sun';
import { buildCraft, DECK_HEIGHT, type Craft } from './craft';

/** Background scale: one unit is 1,000 km. The craft scene is in metres. Both share the camera's orientation. */
const U = 1e-6;
const RE = EARTH.radius * U;
const SUN_TILT = 0.45;
const PAD = { lat: 28.6, lon: -80.6 };
const SPLASH = { lat: 32, lon: -118.5 };

export type Label = { x: number; y: number; visible: boolean };

interface Debris {
  object: THREE.Object3D;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}
interface Part {
  object: THREE.Object3D;
  attached: boolean;
  release: () => { velocity: THREE.Vector3; spin: THREE.Vector3 };
}

const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Straight lines between points of time and value. */
const steps = (t: number, list: Array<[number, number]>): number => {
  const i = list.findIndex(([at]) => at > t);
  if (i < 1) return list[i < 0 ? list.length - 1 : 0][1];
  const [[t0, a], [t1, b]] = [list[i - 1], list[i]];
  return a + ((b - a) * (t - t0)) / (t1 - t0);
};
const VIOLENT = new Set<LossCause>(['aero', 'overG', 'srbRecontact', 'burnup', 'moduleAttached', 'chuteTorn']);
const vec = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** Thickness of the air near the ground, for the look only. */
const HAZE = 0.00009;

export class FlightScene {
  readonly labels: Record<'earth' | 'moon', Label> = {
    earth: { x: 0, y: 0, visible: false }, moon: { x: 0, y: 0, visible: false },
  };
  /** Shifts the picture right by this share of the width, to leave room for text. */
  offset = 0;
  /** Shifts the picture up, clear of the bottom panel. */
  lift = 0;
  /** Called once if the graphics driver drops the page. */
  onGraphicsLost: (() => void) | null = null;
  protected renderer: THREE.WebGLRenderer;
  protected composer: EffectComposer;
  protected bloom: UnrealBloomPass;
  private room: Promise<THREE.Texture>;
  private haze = new THREE.FogExp2(0x9db8d0, HAZE);
  private space = new THREE.Scene();
  protected local = new THREE.Scene();
  private spaceCam = new THREE.PerspectiveCamera(42, 1, 0.0005, 3000);
  protected cam = new THREE.PerspectiveCamera(42, 1, 0.5, 90_000);
  private sky = new THREE.Group();
  private stars!: THREE.Points;
  private earthPivot = new THREE.Group();
  private earth = new THREE.Group();
  private clouds!: THREE.Mesh;
  private night!: THREE.Mesh;
  private veil!: THREE.Mesh;
  private limb!: THREE.Mesh;
  private patch!: THREE.Mesh;
  private moon!: THREE.Mesh;
  private sunSprite!: THREE.Sprite;
  private dome!: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private airMaterials: THREE.ShaderMaterial[] = [];
  private sun = new THREE.DirectionalLight(0xfff4e2, 3.4);
  private spaceSun = new THREE.DirectionalLight(0xfff6ea, 3.2);
  private fill = new THREE.HemisphereLight(0x9fc4ff, 0x55606a, 0.5);
  protected pivot = new THREE.Group();
  protected ground = new THREE.Group();
  private ocean!: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>;
  protected smoke!: Smoke;
  private plasma!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private craft: Craft | null = null;
  /** The whole vehicle, moving inside the pivot. */
  protected body: THREE.Group | null = null;
  /** Looks back down the hull from a camera bolted to it. */
  first = false;
  private parts: Part[] = [];
  protected debris: Debris[] = [];
  protected fire: Fireball | null = null;
  private seen: Mission | null = null;
  private wingOut = 0;
  protected focus = 45;
  private yaw = 0.7;
  private pitch = 0.05;
  protected zoom = 1;
  protected view = { distance: 170, yaw: 0.7, pitch: 0.05 };
  /** What the player added by dragging. */
  protected drag = { yaw: 0, pitch: 0 };
  protected shot = '';
  protected clock = 0;
  protected disposed = false;
  private size = { w: 0, h: 0 };
  readonly mouse: MouseLook;
  readonly photo: PhotoCamera;
  protected quality: Quality;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
    this.composer.addPass(new RenderPass(this.space, this.spaceCam));
    const near = new RenderPass(this.local, this.cam);
    near.clear = false;
    near.clearDepth = true;
    this.composer.addPass(near);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.4, 0.5, 1.7);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.quality = new Quality(this.renderer, { composer: this.composer, bloom: this.bloom, sun: this.sun }, () => this.resize(this.size.w, this.size.h));
    // Sized before the heavy work starts: later the page would have to wait for the graphics card.
    this.resize(canvas.clientWidth, canvas.clientHeight);
    this.room = roomLight(this.renderer);
    this.local.fog = this.haze;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.local.add(this.sun, this.sun.target, this.fill, this.pivot, this.ground);
    this.buildSpace();
    this.buildGround();
    // Browsers keep GPU memory of closed pages for a while; repeated reloads would exhaust small GPUs.
    window.addEventListener('pagehide', this.release);
    window.addEventListener('pageshow', this.onShow);
    canvas.addEventListener('webglcontextlost', this.onLost);
    this.mouse = new MouseLook(canvas);
    this.mouse.onMove = this.onMove;
    let bolted = false;
    this.photo = new PhotoCamera(this.cam, canvas, this.mouse, (on) => {
      if (on) bolted = this.first;
      this.first = !on && bolted;
      this.quality.sharpen(on);
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  async load(): Promise<void> {
    const craft = await buildCraft();
    if (this.disposed) return;
    this.body = craft.root;
    this.pivot.add(craft.root);
    craft.launcher.rotation.y = Math.PI;
    this.ground.add(craft.launcher);
    this.buildPlasma(craft.root);
    const out = (x: number, y: number, z: number, sx = 0, sy = 0, sz = 0) => () => ({ velocity: vec(x, y, z), spin: vec(sx, sy, sz) });
    const part = (object: THREE.Object3D, release: Part['release']): Part => ({ object, attached: true, release });
    this.parts = [
      part(craft.boosters[0].group, out(0, -9, 13, 0.12, 0, 0.03)),
      part(craft.boosters[1].group, out(0, -9, -13, -0.12, 0, 0.03)),
      part(craft.las, out(3, 45, 0, 0, 0, -0.15)),
      part(craft.service.fairing, out(-4, -16, 6, 0.4, 0, 0.3)),
      part(craft.core.group, out(0, -5, 0, 0, 0, 0.01)),
      part(craft.lvsa, out(0, -5, 0, 0, 0, 0.01)),
      part(craft.upper.group, out(0, -2.2, 0, 0, 0, 0.015)),
      part(craft.service.group, out(0, -2.6, 0.6, 0.05, 0, 0.03)),
    ];
    await this.warm();
    // Drawing starts here: update() waits for the craft.
    this.craft = craft;
  }

  /** Prepares everything for drawing without freezing the page. */
  protected async warm(): Promise<void> {
    this.local.environment = await this.room;
    if (this.disposed) return;
    const target = this.composer.readBuffer;
    await Promise.all([warmBloom(this.renderer, this.bloom), warm(this.renderer, target, this.space, this.spaceCam), warm(this.renderer, target, this.local, this.cam)]);
  }

  resize(w: number, h: number) {
    const width = Math.floor(w * this.renderer.getPixelRatio());
    if (w < 2 || h < 2 || (w === this.size.w && h === this.size.h && this.canvas.width === width)) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    for (const c of [this.cam, this.spaceCam]) {
      c.aspect = w / h;
      c.updateProjectionMatrix();
    }
  }

  dispose() {
    this.disposed = true;
    this.photo.stop();
    this.mouse.dispose();
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('pagehide', this.release);
    window.removeEventListener('pageshow', this.onShow);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.quality.dispose();
    this.composer.dispose();
    this.release();
  }

  /** The Back button can revive the page after its graphics were released. */
  private onShow = (e: PageTransitionEvent) => {
    if (e.persisted) window.location.reload();
  };
  private onLost = () => {
    if (this.disposed) return;
    this.disposed = true;
    this.onGraphicsLost?.();
  };
  private release = () => {
    this.disposed = true;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  };
  /** Which side of the orbit plane the camera is on: +1 shows prograde to the right, as at launch. */
  get side(): 1 | -1 {
    return this.cam.position.z >= 0 ? 1 : -1;
  }
  private onMove = (right: number, down: number) => {
    this.drag.yaw += right;
    this.drag.pitch = clamp(this.drag.pitch + down, -2.8, 2.8);
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.001), 0.35, 3.5);
  };

  // ---------------------------------------------------------------- construction

  private buildSpace() {
    const tex = new THREE.TextureLoader();
    const map = (name: string, srgb = true) => {
      const t = tex.load(`/assets/planets/${name}`);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
    const globe = new THREE.SphereGeometry(1, 192, 96);
    const sphere = (r: number, m: THREE.Material) => {
      const o = new THREE.Mesh(globe, m);
      o.scale.setScalar(r);
      return o;
    };
    const earthMap = map('earth.jpg');
    const surface = sphere(RE, new THREE.MeshStandardMaterial({ map: earthMap, roughness: 0.85 }));
    const night = createEarthNightMaterial(map('earth_night.jpg'));
    const veil = createEarthSurfaceScatteringMaterial(0.5);
    const limb = createPlanetAtmosphereMaterial({ dayColor: 0x5aa8ff, twilightColor: 0xff8a4a, intensity: 1.0, power: 2.4, nightFloor: 0.02 });
    this.airMaterials = [night, veil, limb];
    const cloudMap = map('earth-clouds.png');
    this.clouds = sphere(RE * 1.0014, new THREE.MeshStandardMaterial({ map: cloudMap, alphaMap: cloudMap, transparent: true, depthWrite: false, roughness: 1 }));
    this.night = sphere(RE * 1.0004, night);
    this.veil = sphere(RE * 1.0025, veil);
    this.limb = sphere(RE * 1.022, limb);
    // Sky haze (order -1) must fall over everything that belongs to the ground.
    this.night.renderOrder = -5;
    this.clouds.renderOrder = -4;
    this.veil.renderOrder = -3;
    this.earth.add(surface, this.night, this.clouds);
    this.earthPivot.add(this.earth);
    this.space.add(this.earthPivot);
    const shells = new THREE.Group();
    shells.add(this.veil, this.limb);
    this.earthPivot.add(shells);

    this.patch = new THREE.Mesh(this.patchGeometry(), new THREE.MeshStandardMaterial({ map: padTexture(), transparent: true, depthWrite: false, roughness: 0.95 }));
    this.patch.renderOrder = -6;
    this.space.add(this.patch);

    const moonMap = map('moon.jpg');
    this.moon = sphere(MOON.radius * U, new THREE.MeshStandardMaterial({ map: moonMap, bumpMap: moonMap, bumpScale: 0.8, roughness: 1 }));
    this.space.add(this.moon);

    const rnd = mulberry(11);
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < 5200; i++) {
      const z = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      pos.push(r * Math.cos(a) * 2000, r * Math.sin(a) * 2000, z * 2000);
      const b = 0.12 + 0.95 * Math.pow(rnd(), 9);
      const w = rnd();
      col.push(b * (0.85 + 0.15 * w), b * 0.93, b * (1 - 0.15 * w));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    this.sky.add(this.stars);
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(5, 4.7, 4.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sunSprite.scale.setScalar(130);
    this.space.add(this.sky, this.sunSprite, this.spaceSun, this.spaceSun.target, new THREE.AmbientLight(0x8fa6c8, 0.025));

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1000, 48, 48),
      new THREE.ShaderMaterial({
        uniforms: { uDensity: { value: 1 }, uDip: { value: 0 }, uDay: { value: 1 }, uSun: { value: new THREE.Vector3() }, uThin: { value: 1 } },
        vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
          uniform float uDensity, uDip, uDay, uThin; uniform vec3 uSun; varying vec3 vD;
          void main() {
            vec3 d = normalize(vD);
            float above = asin(clamp(d.y, -1.0, 1.0)) + uDip;
            float e = max(0.0, above);
            float w = mix(0.03, 0.42, uDensity);
            float haze = exp(-e / w);
            vec3 zenith = vec3(0.045, 0.16, 0.42);
            vec3 horizon = mix(vec3(0.22, 0.5, 0.98), vec3(0.58, 0.72, 0.86), uDensity);
            float s = max(0.0, dot(d, uSun));
            vec3 c = mix(zenith, horizon, haze) + vec3(1.0, 0.75, 0.45) * pow(s, 24.0) * 0.35 * uDensity;
            float a = max(uDensity, haze * uThin) * uDay;
            // Below the horizon only a thin band of haze lies over the ground.
            a *= above < 0.0 ? 0.85 * exp(above / (0.035 + 0.12 * uDensity * uDensity)) : 1.0;
            gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
          }`,
        transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide,
      })
    );
    this.dome.renderOrder = -1;
    this.stars.renderOrder = -2;
    this.space.add(this.dome);
  }

  /** A 260 km wide curved tile of the Cape, sharper than the global map. Centre at the origin. */
  private patchGeometry() {
    const half = 0.13;
    const g = new THREE.PlaneGeometry(half * 2, half * 2, 64, 64);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      p.setY(i, Math.sqrt(RE * RE - x * x - z * z) - RE + 0.00003);
    }
    g.computeVertexNormals();
    return g;
  }

  private buildGround() {
    const add = (g: THREE.BufferGeometry, color: number, x: number, y: number, z: number, ry = 0) => {
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.96 }));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.receiveShadow = true;
      m.castShadow = true;
      this.ground.add(m);
      return m;
    };
    const y = -DECK_HEIGHT;
    const field = new THREE.Mesh(new THREE.CircleGeometry(9000, 96), new THREE.MeshStandardMaterial({ map: fieldTexture(), roughness: 1, transparent: true }));
    field.rotation.x = -Math.PI / 2;
    field.position.y = y - 12.5;
    field.receiveShadow = true;
    field.renderOrder = -5;
    this.ground.add(field);
    // Launch mound with the flame trench running through it.
    for (const s of [-1, 1]) {
      const slab = new THREE.CylinderGeometry(48, 66, 12.4, 4, 1);
      slab.rotateY(Math.PI / 4);
      slab.scale(1.25, 1, 0.42);
      add(slab, 0x77756f, 0, y - 6.2, s * 31);
    }
    add(new THREE.BoxGeometry(150, 0.6, 26), 0x4b4a48, 0, y - 12, 0);
    add(new THREE.BoxGeometry(260, 0.5, 34), 0xa79f8f, -205, y - 12, 0);
    // Lightning towers and the deluge water tank.
    for (const [x, z] of [[-74, 82], [-74, -82], [92, -46]]) {
      add(new THREE.CylinderGeometry(0.5, 1.5, 150, 6, 1), 0x8f9398, x, y + 62, z);
      add(new THREE.CylinderGeometry(0.4, 0.8, 32, 8), 0xd9dbdd, x, y + 153, z);
    }
    add(new THREE.CylinderGeometry(1.6, 2.4, 70, 12), 0xb9bab7, -150, y + 22, -60);
    add(new THREE.SphereGeometry(10, 32, 20), 0xc4c5c2, -150, y + 62, -60);
    for (const s of [-1, 1]) add(new THREE.SphereGeometry(13, 32, 20), 0xc9c9c6, -230, y - 2, -200 + s * 60);
    this.smoke = new Smoke();
    this.ground.add(this.smoke.points);

    this.ocean = new THREE.Mesh(
      new THREE.CircleGeometry(55_000, 96),
      new THREE.MeshStandardMaterial({ color: 0x1b4a63, roughness: 0.42, metalness: 0.1, bumpMap: waveTexture(), bumpScale: 5, transparent: true })
    );
    this.ocean.rotation.x = -Math.PI / 2;
    this.ocean.renderOrder = -5;
    this.ocean.visible = false;
    this.local.add(this.ocean);
  }

  private buildPlasma(root: THREE.Object3D) {
    const g = new THREE.LatheGeometry(
      [[0, -0.5], [1.6, -0.35], [2.7, 0.15], [3.0, 1.2], [2.7, 4], [2.1, 10], [1.2, 19], [0.2, 30]].map(([r, h]) => new THREE.Vector2(r, h)), 48
    );
    this.plasma = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uHeat: { value: 0 }, uT: { value: 0 } },
        vertexShader: `varying float vH; varying vec3 vN; varying vec3 vP; varying float vA;
          void main(){ vH = position.y; vA = atan(position.z, position.x); vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vP = mv.xyz; gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform float uHeat, uT; varying float vH; varying vec3 vN; varying vec3 vP; varying float vA;
          void main(){
            float f = abs(dot(normalize(vN), normalize(-vP)));
            float streak = 0.75 + 0.25 * sin(vA * 9.0 + sin(vH * 0.7 - uT * 22.0) * 1.7);
            float fall = exp(-max(vH, 0.0) * 0.16);
            float shell = mix(1.0 - f, f, smoothstep(0.0, 6.0, vH));
            vec3 c = mix(vec3(1.0, 0.28, 0.12), vec3(1.0, 0.78, 0.62), fall * uHeat);
            float a = clamp(shell * fall * streak * uHeat * 1.15, 0.0, 1.0);
            gl_FragColor = vec4(c * a * 2.2, a);
          }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      })
    );
    this.plasma.position.y = 79.6;
    this.plasma.visible = false;
    root.add(this.plasma);
  }

  // ---------------------------------------------------------------- per frame

  /** Lines the vehicle's parts up with the mission state; releases parts that just separated. */
  private syncParts(m: Mission) {
    const jump = this.seen !== m;
    if (!jump && m.phase === 'done') {
      if (!this.fire && m.result?.cause && VIOLENT.has(m.result.cause)) this.breakUp(m);
      return;
    }
    this.seen = m;
    const f = m.flight;
    const a = m.ascent;
    const onCore = !f;
    const want = [
      a.srbAttached, a.srbAttached, a.lasAttached && onCore, a.lasAttached && onCore, onCore, onCore,
      !f || f.icpsAttached, m.moduleAttached,
    ];
    if (jump) {
      for (const d of this.debris) d.object.removeFromParent();
      this.debris = [];
      this.fire?.dispose();
      this.fire = null;
      this.craft!.root.visible = true;
      this.craft!.root.add(this.craft!.crew);
      this.craft!.crew.position.set(0, 79.6, 0);
      this.craft!.crew.rotation.set(0, 0, 0);
      this.smoke.reset();
      this.shot = '';
      this.wingOut = f ? 1 : 0;
    }
    this.parts.forEach((p, i) => {
      if (want[i] === p.attached && !jump) return;
      p.object.removeFromParent();
      p.object.position.set(0, 0, p.object === this.craft!.boosters[0].group ? 6.45 : p.object === this.craft!.boosters[1].group ? -6.45 : 0);
      p.object.rotation.set(0, 0, 0);
      p.attached = want[i];
      if (p.attached) this.craft!.root.add(p.object);
      else if (!jump) this.detach(p.object, p.release());
    });
  }

  /** Hands an object to the free-flying debris list, keeping where it is and how it points. */
  protected detach(object: THREE.Object3D, r: ReturnType<Part['release']>) {
    this.pivot.updateMatrixWorld(true);
    const holder = new THREE.Group();
    holder.position.copy(this.body!.position);
    const spinner = new THREE.Group();
    spinner.quaternion.copy(this.pivot.quaternion);
    spinner.add(holder);
    holder.add(object);
    this.local.add(spinner);
    this.debris.push({ object: spinner, velocity: r.velocity.applyQuaternion(this.pivot.quaternion), spin: r.spin, age: 0 });
  }

  /** The vehicle comes apart. During launch the abort tower carries the crew module away from it. */
  private breakUp(m: Mission) {
    const craft = this.craft!;
    this.fire = new Fireball(m.flight ? 0.25 : 1);
    this.local.add(this.fire.group);
    const saved = !m.flight && m.ascent.lasAttached;
    const rnd = mulberry(5);
    const spread = (n: number) => (rnd() - 0.5) * n;
    for (const p of this.parts) {
      if (!p.attached) continue;
      p.attached = false;
      const escape = saved && p.object === craft.las;
      this.detach(p.object, escape
        ? { velocity: vec(0, 62, 0), spin: vec(0, 0, 0) }
        : { velocity: vec(spread(26), spread(20) - 6, spread(26)), spin: vec(spread(1.2), 0, spread(1.2)) });
    }
    this.detach(craft.crew, saved ? { velocity: vec(0, 62, 0), spin: vec(0, 0, 0) } : { velocity: vec(0, 0, 0), spin: vec(0.5, 0, 0.7) });
  }

  update(m: Mission, dt: number, ignition: number) {
    const craft = this.craft;
    if (!craft || this.disposed) return;
    this.clock += dt;
    this.syncParts(m);
    const a = m.ascent;
    const f = m.flight;
    const e = m.entry;
    const flown = m.phase === 'pad' || !f;

    // Position: angle around Earth, altitude, craft attitude in the local east/up frame.
    let theta: number;
    let alt: number;
    let tilt: number;
    if (flown) {
      theta = a.theta;
      alt = a.r - EARTH.radius;
      tilt = -a.pitch * DEG;
    } else if (e) {
      theta = Math.atan2(f.y, f.x) + e.range / EARTH.radius;
      alt = e.altitude;
      tilt = -(Math.PI / 2 - e.gamma) + Math.PI + (e.drogue > 0 ? 0 : 0.25 * Math.cos(e.bank * DEG));
    } else {
      theta = Math.atan2(f.y, f.x);
      alt = Math.hypot(f.x, f.y) - EARTH.radius;
      tilt = -(m.heading - theta);
    }
    this.pivot.rotation.z = tilt;
    this.pivot.rotation.y = 0;

    this.updateCamera(m, dt, alt);
    this.updateSpace(m, theta, alt);
    this.updateGround(m, alt, dt);
    this.updateEngines(m, ignition);

    craft.root.position.y = -this.focus;
    this.wingOut = clamp(this.wingOut + (f ? dt * 0.25 : -1), 0, 1);
    for (const w of craft.service.wings) {
      w.visible = this.wingOut > 0.01;
      w.scale.x = Math.max(0.02, smooth(0, 1, this.wingOut));
    }
    if (e) {
      craft.drogues.visible = e.drogue > 0 && e.mains === 0;
      craft.drogues.scale.setScalar(clamp(e.drogue / 1.5, 0.05, 1));
      craft.mains.visible = e.mains > 0;
      // Cords hold the cloth back twice, so that it opens in three steps.
      const open = steps(e.mains, [[0, 0.06], [0.8, 0.28], [2.4, 0.31], [3.2, 0.58], [4.8, 0.62], [6.2, 1]]);
      craft.mains.scale.set(open, 0.4 + 0.6 * open, open);
    } else craft.drogues.visible = craft.mains.visible = false;
    const heat = e ? clamp(e.heat / 1.3e6, 0, 1) : 0;
    this.plasma.visible = heat > 0.03;
    this.plasma.material.uniforms.uHeat.value = heat;
    this.plasma.material.uniforms.uT.value = this.clock;

    this.fire?.update(dt);
    const rate = m.phase === 'done' ? 1 : Math.min(m.warp, 3);
    for (const d of this.debris) {
      d.age += dt;
      d.object.position.addScaledVector(d.velocity, dt * rate);
      d.object.rotateX(d.spin.x * dt * rate);
      d.object.rotateZ(d.spin.z * dt * rate);
    }
    this.debris = this.debris.filter((d) => {
      if (d.age < 40 && m.warp < 200) return true;
      d.object.removeFromParent();
      return false;
    });
    this.quality.watch(dt);
    this.composer.render(dt);
    this.photo.drawn();
  }

  /** Height on the vehicle to look at, distance, yaw and pitch of each shot. Yaw is the side the camera stands on. */
  protected framing(shot: string): [number, number, number, number] {
    return ({
      pad: [45, 215, 1.15, -0.03], boost: [38, 225, 1.25, -0.08], core: [44, 150, 2.35, 0.12], upper: [74, 40, 2.5, 0.22],
      orion: [79, 27, 2.6, 0.28], moon: [79, 25, 0, 0], cruise: [79, 27, 2.4, 1.12], capsule: [81, 16, 2.6, 0.25], entry: [81, 17, 2.2, 0.16], drogue: [98, 80, 2.2, 0.05], mains: [124, 205, 2.2, -0.02],
    } as Record<string, [number, number, number, number]>)[shot];
  }
  /** Radius of the hull and height of the camera bolted to it, or null where none is carried. */
  protected mount(shot: string): [number, number] | null {
    return ({ pad: [4.2, 58], boost: [4.2, 58], core: [4.2, 58], upper: [2.6, 75], orion: [2.1, 79], moon: [2.1, 79], cruise: [2.1, 79] } as Record<string, [number, number]>)[shot] ?? null;
  }
  protected updateCamera(m: Mission, dt: number, alt: number) {
    const f = m.flight;
    const e = m.entry;
    const shot = m.phase === 'pad' ? 'pad' : !f ? (m.ascent.srbAttached ? 'boost' : 'core') : e ? (e.mains > 0 ? 'mains' : e.drogue > 0 ? 'drogue' : 'entry') : f.icpsAttached ? 'upper' : !m.moduleAttached ? 'capsule' : moonRange(f, f.t) < 40_000_000 ? 'moon' : alt > 40_000_000 ? 'cruise' : 'orion';
    const set = this.framing(shot);
    const cut = this.shot === '';
    if (shot !== this.shot) {
      this.shot = shot;
      this.zoom = 1;
      this.view = { distance: set[1], yaw: set[2], pitch: set[3] };
      this.drag = { yaw: 0, pitch: 0 };
    }
    if (shot === 'moon') {
      // Stand on the far side of the craft from the Moon, a little to one side.
      const d = this.moon.position.clone().normalize().negate().add(vec(0, 0, 0.42)).normalize();
      this.view.pitch = Math.asin(d.y);
      this.view.yaw = Math.atan2(d.z, d.x);
    }
    // During the climb the camera stays on the side where D tilts the rocket right on the screen.
    if (m.phase === 'ascent') this.drag.yaw = clamp(this.drag.yaw, 0.2 - this.view.yaw, Math.PI - 0.2 - this.view.yaw);
    const yawGoal = this.view.yaw + this.drag.yaw;
    const pitchGoal = clamp(this.view.pitch + this.drag.pitch, -1.45, 1.45);
    const k = cut ? 1 : 1 - Math.exp(-dt * 2.2);
    this.focus += (set[0] - this.focus) * k;
    this.yaw += Math.atan2(Math.sin(yawGoal - this.yaw), Math.cos(yawGoal - this.yaw)) * (cut ? 1 : 1 - Math.exp(-dt * 7));
    this.pitch += (pitchGoal - this.pitch) * (cut ? 1 : 1 - Math.exp(-dt * 7));
    // Launch camera starts at ground level and lets the vehicle climb past it.
    const lift = shot === 'boost' ? smooth(0, 1400, alt) : 1;
    const goal = this.view.distance * this.zoom * (shot === 'boost' ? 1.17 - 0.17 * lift : 1);
    const d = cut ? goal : THREE.MathUtils.lerp(this.cam.position.length() || goal, goal, k);
    const dir = vec(...behind(this.yaw + Math.PI, this.pitch));
    this.cam.position.copy(dir.multiplyScalar(d));
    const floor = -this.focus - DECK_HEIGHT - 9 - alt;
    if (this.cam.position.y < floor) this.cam.position.y = floor;
    const look = vec(0, 0);
    const { shake } = settings();
    if (shake && flownShake(m)) {
      const s = 0.16 * clamp(1 - alt / 30_000, 0.15, 1);
      look.set(Math.sin(this.clock * 61) * s, Math.sin(this.clock * 47) * s, 0);
    } else if (shake && e && e.g > 2 && !e.drogue) look.set(Math.sin(this.clock * 53), Math.sin(this.clock * 67), 0).multiplyScalar(0.012 * e.g);
    const { width, height } = this.canvas;
    for (const c of [this.cam, this.spaceCam]) c.setViewOffset(width, height, -this.offset * width, this.lift * height, width, height);
    const bolt = this.first ? this.mount(shot) : null;
    this.cam.up.set(0, 1, 0);
    if (bolt) {
      const q = this.pivot.quaternion;
      const [r, y] = bolt;
      this.cam.position.set(r * 0.72 + 1.1, y - this.focus, r * 0.72 + 1.1).applyQuaternion(q);
      look.add(vec(r * 0.35, y - this.focus - 40, r * 0.35).applyQuaternion(q));
      this.cam.up.set(1, 0, 1).normalize().applyQuaternion(q);
    }
    this.cam.lookAt(look);
    this.photo.place(look, () => floor);
    if (this.spaceCam.fov !== this.cam.fov) {
      this.spaceCam.fov = this.cam.fov;
      this.spaceCam.updateProjectionMatrix();
    }
    this.spaceCam.quaternion.copy(this.cam.quaternion);
    this.spaceCam.position.set(0, (this.cam.position.y + this.focus) * U, 0);
  }

  protected updateSpace(m: Mission, theta: number, alt: number) {
    const e = m.entry;
    const local = (angle: number, z = 0) => vec(Math.sin(angle - theta), Math.cos(angle - theta), z);
    const sunDir = local(SUN_ANGLE, SUN_TILT).normalize();
    const r = (EARTH.radius + alt) * U;
    this.earthPivot.position.set(0, -r, 0);
    // Earth's orientation: the pad sits under the vehicle at liftoff, the recovery zone under the capsule at the end.
    const site = e ? SPLASH : PAD;
    const siteAngle = e ? theta + (RECOVERY_RANGE - e.range) / EARTH.radius : 0;
    this.earth.quaternion.copy(siteRotation(site.lat, site.lon));
    if (!e && m.flight) this.earth.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(vec(0, 1), ((m.time - 480) / 86_164) * Math.PI * 2));
    this.earthPivot.rotation.z = theta - siteAngle;
    this.clouds.rotation.y = m.time * 2e-6 + 0.4;

    const nearPad = !m.flight && alt < 220_000;
    this.patch.visible = nearPad;
    this.patch.position.set(-Math.sin(theta) * RE, Math.cos(theta) * RE - r, 0);
    this.patch.rotation.z = theta;
    (this.patch.material as THREE.MeshStandardMaterial).opacity = 1 - smooth(70_000, 200_000, alt);

    const mp = moonPosition(m.time);
    const cx = (EARTH.radius + alt) * Math.cos(theta);
    const cy = (EARTH.radius + alt) * Math.sin(theta);
    const dx = (mp.x - cx) * U;
    const dy = (mp.y - cy) * U;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    this.moon.position.set(-dx * st + dy * ct, dx * ct + dy * st, 0);
    // Near side toward Earth: the map's 0° longitude is on +X.
    const toEarth = vec(0, -r).sub(this.moon.position);
    this.moon.rotation.set(0, 0, Math.atan2(toEarth.y, toEarth.x));

    this.sky.rotation.z = theta;
    this.sunSprite.position.copy(sunDir).multiplyScalar(1500);
    this.spaceSun.position.copy(sunDir).multiplyScalar(100);
    this.sun.position.copy(sunDir).multiplyScalar(260);
    const size = !m.flight ? 110 : e ? (e.mains > 0 ? 80 : 12) : 24;
    const sc = this.sun.shadow.camera;
    if (sc.right !== size) {
      sc.left = sc.bottom = -size;
      sc.right = sc.top = size;
      sc.near = 10;
      sc.far = 600;
      sc.updateProjectionMatrix();
    }

    // Eclipse by Earth: the craft goes dark behind the planet.
    const sinHorizon = EARTH.radius / (EARTH.radius + alt);
    const horizon = -Math.sqrt(1 - sinHorizon * sinHorizon);
    const lit = smooth(horizon - 0.03, horizon + 0.03, sunDir.y);
    const density = Math.exp(-alt / 9000);
    this.sun.intensity = (3.4 - 1.3 * density) * lit;
    this.fill.intensity = 0.07 + 0.55 * density * lit + 0.5 * smooth(20_000_000, 200_000, alt) * smooth(-0.3, 0.5, sunDir.y);
    this.local.environmentIntensity = 0.2 + 0.05 * density + 0.15 * lit;
    for (const air of this.airMaterials) air.uniforms.uSunDir.value.copy(sunDir);
    this.airMaterials[1].uniforms.uAltitudeFade.value = smooth(20_000, 600_000, alt);
    this.airMaterials[2].uniforms.uAltitudeFade.value = smooth(300_000, 3_000_000, alt);
    // Layers that would draw nothing still cost a full screen of shading.
    this.veil.visible = alt > 20_000;
    this.limb.visible = alt > 300_000;
    this.night.visible = alt > 40_000;
    const u = this.dome.material.uniforms;
    u.uDensity.value = density;
    u.uDip.value = Math.acos(clamp(sinHorizon, 0, 1));
    u.uThin.value = 1 - smooth(300_000, 3_000_000, alt);
    u.uDay.value = smooth(-0.25, 0.2, sunDir.y);
    u.uSun.value.copy(sunDir);
    this.dome.visible = alt < 3_000_000;

    const spot = (p: THREE.Vector3, out: Label, show: boolean) => {
      const v = p.clone().project(this.spaceCam);
      out.visible = show && v.z < 1 && Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.92;
      out.x = (v.x + 1) / 2;
      out.y = (1 - v.y) / 2;
      // The bottom left corner belongs to the small map.
      if (out.x < 0.3 && out.y > 0.6) out.visible = false;
    };
    this.spaceCam.updateMatrixWorld();
    spot(this.moon.position, this.labels.moon, !!m.flight && !e);
    spot(this.earthPivot.position, this.labels.earth, alt > 60_000_000 && !e);
  }

  protected updateGround(m: Mission, alt: number, dt: number) {
    const a = m.ascent;
    this.ground.visible = !m.flight && alt < 14_000;
    if (this.ground.visible) {
      this.ground.position.set(-a.theta * EARTH.radius, -this.focus - alt, 0);
      const power = m.phase === 'ascent' && a.srbAttached ? 1 : 0;
      this.smoke.update(dt * Math.min(m.warp, 2), power, alt, a.theta * EARTH.radius);
    }
    const e = m.entry;
    this.ocean.visible = !!e && e.altitude < 5000;
    if (e && this.ocean.visible) {
      this.ocean.position.y = -e.altitude - (this.focus - 79.6) + 0.9;
      this.ocean.material.opacity = 1 - smooth(1500, 5000, e.altitude);
    }
    const hazy = this.ground.visible || this.ocean.visible;
    // Thin to nothing instead of switching off: that would rebuild every shader in mid-flight.
    this.haze.density = hazy ? HAZE : 0;
  }

  private updateEngines(m: Mission, ignition: number) {
    const c = this.craft!;
    const a = m.ascent;
    const t = this.clock;
    const flying = m.phase === 'ascent' && a.status === 'flying';
    const vac = smooth(8_000, 65_000, a.r - EARTH.radius);
    const core = flying ? a.throttle : m.phase === 'pad' ? ignition : 0;
    for (const p of c.core.plumes) p.set(core, vac, t);
    const srb = flying && a.srbAttached ? clamp((126 - a.t) / 8, 0.12, 1) : 0;
    for (const b of c.boosters) b.plume.set(srb, vac * 0.8, t);
    const engine = m.burning && m.flight && m.plan ? engineFor(m.flight, planDeltaV(m.plan)).name : null;
    c.upper.plume.set(engine === 'RL10' ? 1 : 0, 0.75, t);
    c.service.plume.set(engine === 'OMS-E' ? 1 : engine === 'AUX' ? 0.35 : 0, 0.7, t);
    this.bloom.strength = flying ? 0.38 : 0.3;
  }
}

function flownShake(m: Mission): boolean {
  return m.phase === 'ascent' && m.ascent.srbAttached;
}

/** Turns the globe so a site is at the top (+Y) with its east toward +X. */
function siteRotation(lat: number, lon: number): THREE.Quaternion {
  const p = lat * DEG;
  const l = lon * DEG;
  const up = vec(Math.cos(l) * Math.cos(p), Math.sin(p), -Math.sin(l) * Math.cos(p));
  const east = vec(-Math.sin(l), 0, -Math.cos(l));
  const south = east.clone().cross(up);
  const from = new THREE.Matrix4().makeBasis(east, up, south);
  return new THREE.Quaternion().setFromRotationMatrix(from.transpose());
}

function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(size: number, paint: (c: CanvasRenderingContext2D, rnd: () => number) => void, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!, mulberry(3));
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const glowTexture = () =>
  canvasTexture(256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.055, 'rgba(255,255,255,1)');
    g.addColorStop(0.08, 'rgba(255,240,214,0.16)');
    g.addColorStop(0.3, 'rgba(255,226,190,0.035)');
    g.addColorStop(1, 'rgba(255,220,180,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });

/** Cape coast from above: scrub and lagoons to the west, Atlantic to the east, pad in the middle. */
const padTexture = () =>
  canvasTexture(2048, (c, rnd) => {
    const S = 2048;
    const coast = (y: number) => S * 0.507 + Math.sin(y / 260) * 34 + Math.sin(y / 71) * 7 + (y - S / 2) * 0.1;
    c.fillStyle = '#12344a';
    c.fillRect(0, 0, S, S);
    c.beginPath();
    c.moveTo(0, 0);
    for (let y = 0; y <= S; y += 8) c.lineTo(coast(y), y);
    c.lineTo(0, S);
    c.closePath();
    c.save();
    c.clip();
    c.fillStyle = '#45543a';
    c.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = ['rgba(74,88,56,.25)', 'rgba(52,66,44,.3)', 'rgba(108,106,78,.2)', 'rgba(38,56,52,.25)'][Math.floor(rnd() * 4)];
      const s = 6 + rnd() * 46;
      c.beginPath();
      c.ellipse(rnd() * S, rnd() * S, s, s * (0.3 + rnd() * 0.7), rnd() * 3, 0, 7);
      c.fill();
    }
    c.strokeStyle = '#1d4052';
    for (const [o, w] of [[62, 34], [128, 20]]) {
      c.lineWidth = w;
      c.beginPath();
      for (let y = 0; y <= S; y += 16) c.lineTo(coast(y) - o - Math.sin(y / 90) * 14, y);
      c.stroke();
    }
    c.restore();
    c.strokeStyle = '#cdbf9c';
    c.lineWidth = 3;
    c.beginPath();
    for (let y = 0; y <= S; y += 8) c.lineTo(coast(y), y);
    c.stroke();
    c.globalCompositeOperation = 'destination-in';
    const g = c.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
  });

const fieldTexture = () =>
  canvasTexture(2048, (c, rnd) => {
    const S = 2048;
    c.fillStyle = '#4d5a3f';
    c.fillRect(0, 0, S, S);
    for (let i = 0; i < 16000; i++) {
      c.fillStyle = ['rgba(84,98,62,.3)', 'rgba(56,70,46,.35)', 'rgba(122,118,88,.22)', 'rgba(40,62,62,.3)'][Math.floor(rnd() * 4)];
      const s = 2 + rnd() * 20;
      c.beginPath();
      c.ellipse(rnd() * S, rnd() * S, s, s * (0.3 + rnd() * 0.7), rnd() * 3, 0, 7);
      c.fill();
    }
    c.fillStyle = '#1b475c';
    c.fillRect(S * 0.545, 0, S, S);
    c.fillStyle = '#d3c5a2';
    c.fillRect(S * 0.541, 0, S * 0.005, S);
    c.fillStyle = '#a79f8f';
    c.fillRect(0, S / 2 - 4, S / 2, 8);
    c.globalCompositeOperation = 'destination-in';
    const g = c.createRadialGradient(S / 2, S / 2, S * 0.28, S / 2, S / 2, S * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
  });

const waveTexture = () => {
  const t = canvasTexture(512, (c, rnd) => {
    c.fillStyle = '#808080';
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2600; i++) {
      const v = Math.floor(90 + rnd() * 90);
      c.strokeStyle = `rgba(${v},${v},${v},.35)`;
      c.lineWidth = 1 + rnd() * 4;
      const x = rnd() * 512;
      const y = rnd() * 512;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 14, y - 5 + rnd() * 10, x + 24 + rnd() * 26, y);
      c.stroke();
    }
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(900, 900);
  return t;
};

/** A lumpy puff, shaded from above, so overlapping puffs read as billows and not as one flat disc. */
function billowTexture(seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const rnd = mulberry(seed);
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * 38;
    const x = 64 + Math.cos(a) * d;
    const y = 64 + Math.sin(a) * d;
    const r = 8 + rnd() * 15;
    const shade = Math.round(150 + 90 * (1 - y / 128) - rnd() * 70);
    const g = c.createRadialGradient(x, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, `rgba(${shade},${shade},${shade},0.5)`);
    g.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  }
  const out = new THREE.CanvasTexture(canvas);
  out.colorSpace = THREE.SRGBColorSpace;
  return out;
}

/** Burning propellant: a bright core that cools unevenly into soot, with trailing sparks. */
export class Fireball {
  readonly group = new THREE.Group();
  private age = 0;
  private puffs: Array<{ sprite: THREE.Sprite; velocity: THREE.Vector3; size: number; cooling: number; soot: number; turn: number }> = [];

  constructor(scale: number) {
    const rnd = mulberry(9);
    const maps = [billowTexture(1), billowTexture(2), billowTexture(3)];
    for (let i = 0; i < 90; i++) {
      const spark = i >= 64;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: maps[i % 3], transparent: true, depthWrite: false, rotation: rnd() * 6,
        blending: spark ? THREE.AdditiveBlending : THREE.NormalBlending,
      }));
      const d = vec(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      // Propellant burns along the length of the tank, not from one point.
      sprite.position.copy(d).multiplyScalar(5 * scale * rnd());
      sprite.position.y += (rnd() - 0.5) * 44 * scale;
      sprite.renderOrder = spark ? 5 : 4;
      this.puffs.push({
        sprite,
        velocity: d.multiplyScalar((spark ? 45 + rnd() * 50 : 4 + rnd() * 30) * scale),
        size: (spark ? 0.7 + rnd() * 1.1 : 10 + rnd() * 20) * scale,
        cooling: spark ? 0.8 : 0.9 + rnd() * 2.6,
        soot: 0.05 + rnd() * 0.16,
        turn: (rnd() - 0.5) * 0.8,
      });
      this.group.add(sprite);
    }
  }
  update(dt: number) {
    this.age += dt;
    for (const p of this.puffs) {
      const heat = Math.exp(-this.age * p.cooling);
      p.velocity.multiplyScalar(Math.exp(-dt * 0.9));
      p.sprite.position.addScaledVector(p.velocity, dt);
      p.sprite.scale.setScalar(p.size * (0.5 + 1.4 * (1 - Math.exp(-this.age * 2.2))));
      const m = p.sprite.material;
      m.rotation += p.turn * dt;
      m.color.setRGB(p.soot + 6 * heat, p.soot * 0.95 + 2.6 * heat ** 1.7, p.soot * 0.9 + 1.2 * heat ** 3.5);
      m.opacity = m.blending === THREE.AdditiveBlending ? heat : Math.max(0, 0.9 - this.age / 8);
    }
  }
  dispose() {
    this.group.removeFromParent();
    for (const p of this.puffs) {
      p.sprite.material.map?.dispose();
      p.sprite.material.dispose();
    }
  }
}

/** Launch smoke: world-fixed soft sprites that billow off the pad and trail the boosters. */
class Smoke {
  readonly points: THREE.Points;
  private readonly n = 700;
  private pos = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private age = new Float32Array(this.n).fill(1e3);
  private data = new Float32Array(this.n * 2);
  private next = 0;
  private due = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('info', new THREE.BufferAttribute(this.data, 2));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: puffTexture() } },
        vertexShader: `attribute vec2 info; varying float vA; varying float vY;
          void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vA = info.y; vY = position.y; gl_PointSize = min(620.0, info.x * projectionMatrix[1][1] * 480.0 / -mv.z); gl_Position = projectionMatrix*mv;
          // A puff that has faded would still cost the graphics card its full size.
          if (vA < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
        fragmentShader: `uniform sampler2D uMap; varying float vA; varying float vY;
          void main(){ vec4 t = texture2D(uMap, gl_PointCoord); float l = mix(0.42, 0.86, gl_PointCoord.y < 0.5 ? 1.0 - gl_PointCoord.y : 0.5); gl_FragColor = vec4(vec3(1.0,0.975,0.94)*l, t.a*vA); }`,
        transparent: true, depthWrite: false,
      })
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }
  reset() {
    this.age.fill(1e3);
    this.due = 0;
  }
  update(dt: number, power: number, alt: number, x: number) {
    this.due += dt * power * (alt < 300 ? 95 : 70);
    while (this.due > 1) {
      this.due--;
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const low = alt < 220;
      const a = Math.random() * 6.283;
      const s = low ? 26 + Math.random() * 40 : 6;
      const along = Math.random() < 0.7 ? 1.9 : 0.8;
      this.pos.set([x + (Math.random() - 0.5) * 8, low ? -DECK_HEIGHT - 8 : alt - 45, (Math.random() - 0.5) * 16], i * 3);
      this.vel.set([Math.cos(a) * s * along, low ? 4 + Math.random() * 9 : -30, Math.sin(a) * s * 0.7], i * 3);
      this.age[i] = 0;
    }
    for (let i = 0; i < this.n; i++) {
      const t = (this.age[i] += dt);
      const drag = Math.exp(-dt * 0.7);
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k] *= drag;
        this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
      }
      this.pos[i * 3 + 1] += dt * 2.5;
      this.data[i * 2] = 16 + 26 * Math.sqrt(t);
      this.data[i * 2 + 1] = t > 13 ? 0 : 0.62 * Math.min(1, t * 3) * (1 - t / 13);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.info.needsUpdate = true;
  }
}

const puffTexture = () =>
  canvasTexture(128, (c, rnd) => {
    for (let i = 0; i < 44; i++) {
      const r = 14 + rnd() * 24;
      const a = rnd() * 6.283;
      const d = rnd() * 32;
      const x = 64 + Math.cos(a) * d;
      const y = 64 + Math.sin(a) * d;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,.2)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    }
  });
