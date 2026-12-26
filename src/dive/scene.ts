import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { materials } from '../flight/craft';
import { behind, MouseLook } from '../game/look';
import { PhotoCamera } from '../game/photo';
import { Quality } from '../game/quality';
import { makeGlow } from '../moon/entry';
import { clamp } from '../sim/artemis2/constants';
import { heightOf, type Dive, type GiantId } from '../sim/world/giants';
import { buildProbe } from './probe';

/** Colours of the upper air, the depths and the three layers, from the colours cameras have seen. */
const LOOK: Record<GiantId, { air: string; deep: string; decks: [string, string, string]; tilt: number }> = {
  jupiter: { air: '#c9a27a', deep: '#3a1a0c', decks: ['#f1e2cb', '#b9784a', '#8b7f78'], tilt: 0.05 },
  saturn: { air: '#d8bd86', deep: '#40280f', decks: ['#ecd9ac', '#c19a5b', '#8d8168'], tilt: 0.46 },
  uranus: { air: '#8fd0d6', deep: '#0b3340', decks: ['#d3f1f0', '#7fb4b4', '#3d7f8d'], tilt: 1.7 },
  neptune: { air: '#5f92dc', deep: '#071a4a', decks: ['#dbe8fb', '#6f93c9', '#2f56a4'], tilt: 0.49 },
};
const SUN = new THREE.Vector3(0.5, 0.55, 0.67).normalize();
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const SKY = `
uniform float uZ, uSeen, uLight, uAir; uniform vec3 uDeck, uShift, uSun, uAirCol, uDeep, uC0, uC1, uC2; varying vec3 vDir;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
vec3 deck(vec3 col, vec3 d, float at, vec3 tint, vec3 haze, float seed) {
  float h = at - uZ;
  if (h * d.y <= 0.0) return col;
  float t = h / d.y;
  // Winds stretch the clouds along the planet's turning.
  vec2 p = (d.xz * t + uShift.xz) * vec2(0.02, 0.055) + seed;
  float n = fbm(p + 0.7 * fbm(p * 0.6));
  float lit = clamp(0.62 + 2.4 * (n - fbm(p + uSun.xz * 0.18)), 0.25, 1.15);
  vec3 c = tint * (h > 0.0 ? 0.45 + 0.3 * lit : lit);
  float far = exp(-t / uSeen);
  return mix(col, mix(haze, c, far), smoothstep(0.3, 0.62, n) * (0.25 + 0.75 * far));
}
void main() {
  vec3 d = normalize(vDir);
  vec3 haze = mix(uDeep, uAirCol, uLight);
  float up = 1.0 - exp(-uAir / max(d.y, 0.02));
  vec3 col = d.y > 0.0 ? haze * up * (1.0 - 0.45 * d.y) : mix(haze, uDeep, pow(-d.y, 0.6));
  if (d.y < 0.0) {
    col = deck(col, d, uDeck.z, uC2, haze, 7.0);
    col = deck(col, d, uDeck.y, uC1, haze, 3.0);
    col = deck(col, d, uDeck.x, uC0, haze, 0.0);
  } else {
    col = deck(col, d, uDeck.x, uC0, haze, 0.0);
    col = deck(col, d, uDeck.y, uC1, haze, 3.0);
    col = deck(col, d, uDeck.z, uC2, haze, 7.0);
  }
  // The edge of the planet glows, more thinly the higher you are.
  if (d.y > 0.0) col += haze * (1.0 - up) * 0.9 * exp(-d.y * 16.0);
  float s = max(dot(d, uSun), 0.0);
  col += (vec3(1.0, 0.95, 0.85) * (pow(s, 1800.0) * 6.0 + pow(s, 12.0) * 0.18 * up)) * uLight * uLight;
  // Inside a cloud there is only light from every side.
  vec3 in3 = exp(-pow((uDeck - uZ) / 2.2, vec3(2.0)));
  float puff = 0.75 + 0.25 * fbm(d.xy * 3.0 + d.z * 2.0 + uShift.y * 0.5);
  col = mix(col, uC0 * puff, in3.x * 0.8); col = mix(col, uC1 * puff, in3.y * 0.8); col = mix(col, uC2 * puff, in3.z * 0.8);
  gl_FragColor = vec4(col * (0.1 + 0.9 * uLight), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The probe, the planet it falls into, and the clouds it falls through. */
export class DiveScene {
  offset = 0;
  onGraphicsLost: (() => void) | null = null;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(42, 1, 0.1, 5000);
  private far = new THREE.Group();
  private planet: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private ring: THREE.Mesh;
  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private stars!: THREE.Points;
  private probe = new THREE.Group();
  private parts = buildProbe(materials());
  private glow = makeGlow();
  private sun = new THREE.DirectionalLight(0xfff4e2, 3);
  private fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 0.5);
  private lamp = new THREE.PointLight(0xffe2b8, 0, 12);
  private decks = v(0, 0, 0);
  private shift = v(0, 0, 0);
  private shown: Dive | null = null;
  private open = 0;
  private away = 0;
  /** Seconds since the back cover flew off. */
  private bare = 0;
  private char = 0;
  private cut = 0;
  private heading = -1.25;
  private pitch = 0.18;
  private zoom = 1;
  private clock = 0;
  private gone = false;
  private size = { w: 0, h: 0 };
  readonly mouse: MouseLook;
  readonly photo: PhotoCamera;
  private quality: Quality;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.quality = new Quality(this.renderer, {}, () => this.resize(this.size.w, this.size.h));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0 }));
    const g = new THREE.RingGeometry(1.24, 2.27, 160, 1);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (Math.hypot(pos.getX(i), pos.getY(i)) - 1.24) / 1.03, 0.5);
    this.ring = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, color: 0xb8b0a0 }));
    this.ring.rotation.x = -Math.PI / 2;
    this.far.add(this.planet, this.ring);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fragmentShader: SKY,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      uniforms: {
        uZ: { value: 0 }, uSeen: { value: 100 }, uLight: { value: 1 }, uAir: { value: 0 }, uDeck: { value: this.decks }, uShift: { value: this.shift }, uSun: { value: SUN },
        uAirCol: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uC0: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() },
      },
    }));
    this.sky.renderOrder = -1;
    this.sun.position.copy(SUN).multiplyScalar(50);
    this.lamp.position.set(-2, 2, 3);
    this.buildStars();
    this.glow.scale.setScalar(0.28);
    this.glow.position.y = 0.95;
    this.parts.shell.add(this.glow);
    this.probe.add(this.parts.root, this.lamp);
    this.scene.add(this.far, this.sky, this.stars, this.probe, this.sun, this.fill);
    this.mouse = new MouseLook(canvas);
    this.mouse.onMove = this.onMove;
    this.photo = new PhotoCamera(this.cam, canvas, this.mouse, (on) => this.quality.sharpen(on));
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', this.onLost);
    window.addEventListener('pagehide', this.release);
    window.addEventListener('pageshow', this.onShow);
  }
  async load(): Promise<void> {}
  private buildStars() {
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < 2500; i++) {
      const y = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y) * 1900;
      pos.push(r * Math.cos(a), y * 1900, r * Math.sin(a));
      const b = 0.06 + 0.7 * rnd() ** 9;
      col.push(b, b, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
  }
  private dress(m: Dive) {
    this.shown = m;
    this.open = this.away = this.cut = this.bare = this.char = 0;
    const look = LOOK[m.id];
    const u = this.sky.material.uniforms;
    u.uAirCol.value.set(look.air);
    u.uDeep.value.set(look.deep);
    look.decks.forEach((c, i) => u[`uC${i}`].value.set(c));
    this.decks.set(...(m.planet.layers.map((l) => heightOf(m.planet, l.bar) / 1000) as [number, number, number]));
    this.far.rotation.set(look.tilt, 0, 0.12);
    const loader = new THREE.TextureLoader();
    const put = (url: string, mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial) => loader.load(url, (t) => {
      if (this.gone) return;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      mat.map?.dispose();
      mat.map = t;
      mat.needsUpdate = true;
    });
    put(`/assets/planets/${m.id}.jpg`, this.planet.material);
    this.ring.visible = m.id === 'saturn';
    if (this.ring.visible) put('/assets/planets/saturn_ring.png', this.ring.material as THREE.MeshBasicMaterial);
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
  }
  dispose() {
    this.quality.dispose();
    this.photo.stop();
    this.mouse.dispose();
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
  private onMove = (right: number, down: number) => {
    this.heading += right;
    this.pitch = clamp(this.pitch + down, -0.8, 1.2);
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.001), 0.5, 2.5);
  };

  update(m: Dive, dt: number) {
    if (this.gone || !this.size.w) return;
    if (this.shown !== m) {
      if (this.shown?.id === m.id && this.planet.material.map) this.open = this.away = this.cut = this.bare = this.char = 0;
      else this.dress(m);
      this.shown = m;
    }
    this.clock += dt;
    const space = m.step === 'aim';
    const { bar, rho } = m.air;
    const u = this.sky.material.uniforms;
    // Sunlight fades with depth: at 22 bar the Galileo probe was in the dark.
    const light = space ? 1 : 1 / (1 + (bar * 0.28) ** 1.3);
    this.far.visible = space;
    this.sky.visible = !space;
    this.stars.visible = space || bar < 0.001;
    if (space) this.planet.rotation.y += dt * 0.01;
    else {
      u.uZ.value = m.s.z / 1000;
      u.uLight.value = light;
      u.uAir.value = bar * 1.3;
      u.uSeen.value = 90 + 900 * clamp(m.s.z / 250_000, 0, 1);
      this.shift.x += (m.s.v * Math.cos(m.s.tilt) * dt * Math.min(m.warp, 6)) / 1000 + dt * 0.05 * m.warp;
      this.shift.y += dt;
    }
    this.sun.intensity = 3 * light;
    this.fill.color.set(LOOK[m.id].air);
    this.fill.groundColor.set(LOOK[m.id].decks[1]);
    this.fill.intensity = space ? 0.15 : 0.12 + 0.9 * light;

    const free = m.step === 'sink' || m.step === 'plunge' || (m.step === 'done' && m.tasted.some((t) => t !== null));
    this.away = free ? this.away + dt : 0;
    const { shell, lid, canopy, burn } = this.parts;
    shell.position.y = -3 * this.away * this.away;
    shell.rotation.x = 0.25 * this.away;
    shell.visible = this.away < 4;
    const chute = m.step === 'shield' || m.step === 'sink';
    // The small parachute pulls the back cover off first, and that pulls out the large one.
    this.bare = chute || free ? this.bare + dt : 0;
    lid.position.set(0, 5 * this.bare + 9 * this.bare * this.bare, 1.5 * this.bare * this.bare);
    lid.rotation.x = 0.9 * this.bare;
    lid.visible = this.bare < 2;
    for (const o of this.parts.hidden) o.visible = this.bare > 0;
    this.open = chute && this.bare > 0.35 ? Math.min(1, this.open + dt * 1.6) : this.open;
    this.cut = m.step === 'plunge' || (m.step === 'done' && this.cut > 0) ? this.cut + dt : 0;
    canopy.visible = this.open > 0 && this.cut < 3 && m.step !== 'aim' && m.step !== 'entry';
    canopy.scale.set(0.1 + 0.9 * this.open, 1, 0.1 + 0.9 * this.open);
    canopy.position.y = 7 * this.cut * this.cut;
    this.glow.material.uniforms.uP.value = m.step === 'entry' ? clamp((rho * m.s.v ** 3) / 9e9, 0, 2.2) : 0;
    this.glow.material.uniforms.uT.value = this.clock;
    const heat = this.glow.material.uniforms.uP.value as number;
    this.char = Math.min(1, this.char + heat * dt * 0.8);
    burn(this.char);
    this.lamp.color.set(heat > 0.05 ? 0xff7a30 : 0xffe2b8);
    this.lamp.intensity = space ? 0 : heat > 0.05 ? 25 * heat : 14 * (1 - light);
    const tilt = space ? 0.5 : m.s.tilt;
    this.probe.quaternion.setFromUnitVectors(v(0, -1, 0), v(Math.cos(tilt), -Math.sin(tilt), 0).normalize());
    this.probe.rotateZ(0.05 * Math.sin(this.clock * 1.3) * (chute || m.step === 'plunge' ? 1 : 0.2));

    const back = (canopy.visible && this.cut === 0 ? 3.6 + 7.4 * this.open : 3.6) * this.zoom * Math.max(1, (0.9 * this.size.h) / this.size.w);
    const mid = v(0, canopy.visible && this.cut === 0 ? 0.45 + 2.5 * this.open : 0.45, 0);
    this.cam.position.set(...behind(this.heading, this.pitch)).multiplyScalar(back).add(mid);
    this.cam.lookAt(mid);
    // The planet waits ahead, whatever side the player looks from.
    this.far.position.copy(v(0.62, -0.08, -0.8).normalize().multiplyScalar(900));
    this.far.scale.setScalar(this.ring.visible ? 190 : 270);
    const { w, h } = this.size;
    this.cam.aspect = w / h;
    // Beside the text of a page, or a little above the panel of instruments.
    this.cam.setViewOffset(w, h, -this.offset * w, this.offset ? 0 : 0.06 * h, w, h);
    this.cam.updateProjectionMatrix();
    this.photo.place(mid);
    this.sky.position.copy(this.cam.position);
    this.stars.position.copy(this.cam.position);
    this.quality.watch(dt);
    this.renderer.render(this.scene, this.cam);
    this.photo.drawn();
  }
}
