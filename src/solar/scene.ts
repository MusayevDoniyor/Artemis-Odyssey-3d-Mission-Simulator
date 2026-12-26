import * as THREE from 'three';
import { behind, MouseLook } from '../game/look';
import { Quality } from '../game/quality';
import { AU_KM, BODIES, bodyOf, MOONS, pathOf, placeOf, type BodyId, type MoonSpec, type Vec } from '../sim/solar/system';

const V = THREE.Vector3;
const EARTH_KM = 6371;
/** Scene units from the Sun to Earth, in both views. */
const AU = 100;
const DOTS: Record<BodyId, number> = {
  sun: 0xffd9a0, mercury: 0xa59b8f, venus: 0xe2c48f, earth: 0x6fa8e0, moon: 0xb8b8b8, mars: 0xd9764a, ceres: 0x9a948c,
  jupiter: 0xd4ab84, saturn: 0xe0c791, uranus: 0x9fd4dc, neptune: 0x6a8fe0, pluto: 0xc7ab92, halley: 0xbfe3ef,
};
interface Ball {
  id: BodyId;
  group: THREE.Group;
  /** Turns once a day; its parent carries the tilt of the axis. */
  spin: THREE.Object3D;
  path: THREE.Line | null;
  points: Vec[];
  at: THREE.Vector3;
  radius: number;
}
interface Small {
  spec: MoonSpec;
  mesh: THREE.Mesh;
  ring: THREE.LineLoop;
  at: THREE.Vector3;
}

/**
 * The whole solar system. `real` blends between two honest views: 0 squeezes the distances and enlarges the bodies,
 * 1 shows distances and sizes on one scale.
 */
export class SolarScene {
  time = Date.now();
  /** Seconds of the map for each second of the player. */
  rate = 86_400;
  wantReal = 0;
  focus: BodyId | null = null;
  onPick: (id: BodyId | null) => void = () => {};
  onGraphicsLost: (() => void) | null = null;
  /** Name tags, moved here directly so that they never lag behind the picture. */
  readonly tags = new Map<string, HTMLElement>();
  /** Pixels covered by panels. */
  room = { left: 0, right: 0, bottom: 0 };
  readonly mouse: MouseLook;
  private quality: Quality;
  private real = 0;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(40, 1, 0.1, 1e5);
  private balls = new Map<BodyId, Ball>();
  private smalls: Small[] = [];
  private belts: Array<{ points: THREE.Points; at: Float32Array; period: number }> = [];
  private light = new THREE.PointLight(0xfff3e0, 3.4, 0, 0);
  private glow!: THREE.Sprite;
  private stars!: THREE.Points;
  private heading = 0.5 + Math.PI;
  private pitch = 0.62;
  private zoom = 1;
  /** Camera distance and target, both eased. */
  private distance = 1500;
  private target = new V();
  private from = new V();
  private leg = 1;
  /** Swings round to the sunlit side on the way, until the player turns the view. */
  private turning = false;
  private moved = 0;
  private raf = 0;
  private last = 0;
  private gone = false;
  private size = { w: 1, h: 1 };

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    this.quality = new Quality(this.renderer, {}, () => this.resize(this.size.w, this.size.h));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.background = new THREE.Color(0x020203);
    this.scene.add(this.light, new THREE.AmbientLight(0x8fa6c8, 0.12));
    this.build();
    this.mouse = new MouseLook(canvas);
    this.mouse.onMove = (right, down) => {
      this.moved += Math.abs(right) + Math.abs(down);
      this.turning = false;
      this.heading += right;
      this.pitch = THREE.MathUtils.clamp(this.pitch + down, -1.5, 1.5);
    };
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('click', this.onClick);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', this.onLost);
    window.addEventListener('pagehide', this.release);
    window.addEventListener('pageshow', this.onShow);
    this.raf = requestAnimationFrame(this.frame);
  }
  dispose() {
    this.gone = true;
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
  private release = () => {
    this.gone = true;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  };
  private onShow = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
  private onLost = () => {
    if (this.gone) return;
    this.gone = true;
    this.onGraphicsLost?.();
  };
  private onDown = () => { this.moved = 0; };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.closer(Math.exp(e.deltaY * 0.0012));
  };
  private onClick = (e: MouseEvent) => {
    if (this.moved > 0.03) return;
    let best: [number, BodyId | null] = [Infinity, null];
    for (const b of this.balls.values()) {
      const s = this.onScreen(b.at, b.radius);
      const gap = Math.hypot(s.x - e.offsetX, s.y - e.offsetY) - s.r;
      if (s.front && gap < 18 && gap < best[0]) best = [gap, b.id];
    }
    if (best[1]) this.onPick(best[1]);
  };
  closer(by: number) {
    this.zoom = THREE.MathUtils.clamp(this.zoom * by, this.focus ? 0.4 : 0.02, this.focus ? 400 : 4);
  }
  go(id: BodyId | null) {
    if (id === this.focus) return;
    this.from.copy(this.target);
    this.leg = 0;
    this.focus = id;
    this.zoom = 1;
    this.turning = id !== null && id !== 'sun';
  }
  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  private build() {
    const load = new THREE.TextureLoader();
    const map = (file: string) => {
      const t = load.load(`/assets/planets/${file}`);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
    const globe = new THREE.SphereGeometry(1, 96, 64);
    for (const id of BODIES) {
      const group = new THREE.Group();
      const spin = new THREE.Group();
      const color = DOTS[id];
      const skin = id === 'sun' ? new THREE.MeshBasicMaterial({ map: map('sun.jpg'), color: new THREE.Color(1.7, 1.55, 1.35) })
        : id === 'halley' ? new THREE.MeshStandardMaterial({ color, roughness: 1 })
          : new THREE.MeshStandardMaterial({ map: map(`${id}.jpg`), roughness: 1 });
      spin.add(new THREE.Mesh(globe, skin));
      if (id === 'earth') {
        const c = map('earth-clouds.png');
        const clouds = new THREE.Mesh(globe, new THREE.MeshStandardMaterial({ map: c, alphaMap: c, transparent: true, depthWrite: false, roughness: 1 }));
        clouds.scale.setScalar(1.008);
        spin.add(clouds);
      }
      if (id === 'saturn') spin.add(this.rings(map('saturn_ring.png')));
      group.rotation.z = -bodyOf(id).axialTiltRad;
      group.add(spin);
      this.scene.add(group);
      let path: THREE.Line | null = null;
      const points = id === 'sun' ? [] : pathOf(id, id === 'halley' ? 1200 : 360);
      if (points.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points.length * 3), 3));
        path = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: id === 'ceres' || id === 'halley' ? 0.25 : 0.5, depthWrite: false }));
        path.frustumCulled = false;
        this.scene.add(path);
      }
      this.balls.set(id, { id, group, spin, path, points, at: new V(), radius: 1 });
    }
    const circle = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 128 }, (_, i) => new V(Math.cos((i / 64) * Math.PI), 0, Math.sin((i / 64) * Math.PI))));
    for (const spec of MOONS) {
      const mesh = new THREE.Mesh(globe, new THREE.MeshStandardMaterial({ color: spec.color, roughness: 1 }));
      const ring = new THREE.LineLoop(circle, new THREE.LineBasicMaterial({ color: spec.color, transparent: true, opacity: 0.3, depthWrite: false }));
      this.scene.add(mesh, ring);
      this.smalls.push({ spec, mesh, ring, at: new V() });
    }
    const rnd = mulberry(7);
    // Asteroid belt and Kuiper belt: random places inside their real limits.
    for (const [count, near, far, tilt, color, period] of [[1800, 2.1, 3.3, 0.16, 0x8d857a, 4.6], [2200, 39, 48, 0.2, 0x7c8794, 290]] as const) {
      const at = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const r = near + (far - near) * (0.5 + 0.5 * (rnd() - rnd()));
        const a = rnd() * Math.PI * 2;
        at.set([r * Math.cos(a), r * (rnd() - 0.5) * tilt * 2, r * Math.sin(a)], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      const points = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }));
      points.frustumCulled = false;
      this.scene.add(points);
      this.belts.push({ points, at, period });
    }
    const sky: number[] = [];
    const shade: number[] = [];
    for (let i = 0; i < 4200; i++) {
      const z = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      sky.push(r * Math.cos(a) * 9e4, z * 9e4, r * Math.sin(a) * 9e4);
      const b = 0.1 + 0.8 * rnd() ** 8;
      shade.push(b, b, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(sky, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
    this.stars.renderOrder = -1;
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    const grad = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,224,170,.9)');
    grad.addColorStop(0.3, 'rgba(255,190,110,.28)');
    grad.addColorStop(1, 'rgba(255,170,90,0)');
    x.fillStyle = grad;
    x.fillRect(0, 0, 128, 128);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.glow);
    this.lay();
  }
  /** Saturn's main rings, 74,500 to 136,800 km from its centre, in radii of the planet. */
  private rings(map: THREE.Texture): THREE.Mesh {
    const [a, b] = [74_500 / 58_232, 136_800 / 58_232];
    const g = new THREE.RingGeometry(a, b, 160, 1);
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - a) / (b - a), 0.5);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xcfc6b4 }));
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  /** Puts a real place on the map. Directions never change, only how far out it is drawn. */
  private draw(at: Vec, out: THREE.Vector3): THREE.Vector3 {
    const r = Math.hypot(...at);
    if (r === 0) return out.set(0, 0, 0);
    const p = 0.45 + 0.55 * this.real;
    return out.set(at[0], at[1], at[2]).multiplyScalar((AU * r ** p) / r);
  }
  private sizeOf(km: number, sun = false): number {
    const easy = sun ? 24 : 3 * (km / EARTH_KM) ** 0.55;
    const real = (km / AU_KM) * AU;
    return Math.exp(Math.log(easy) * (1 - this.real) + Math.log(real) * this.real);
  }
  /** Distance of a moon from its planet on the map. */
  private moonOrbit(planet: number, order: number, km: number): number {
    return Math.exp(Math.log(planet * (1.9 + order * 0.75)) * (1 - this.real) + Math.log((km / AU_KM) * AU) * this.real);
  }
  /** Paths, belts and sizes. They change only while the view blends. */
  private lay() {
    const v = new V();
    const { sun, earth } = Object.fromEntries([...this.balls].map(([k, b]) => [k, b])) as Record<string, Ball>;
    for (const b of this.balls.values()) {
      b.radius = this.sizeOf(bodyOf(b.id).volumetricMeanRadiusM / 1000, b === sun);
      b.group.scale.setScalar(b.radius);
    }
    for (const b of this.balls.values()) {
      if (!b.path) continue;
      const a = b.path.geometry.getAttribute('position') as THREE.BufferAttribute;
      const stretch = b.id === 'moon' ? this.moonOrbit(earth.radius, 0.4, 384_400) / (384_400 / AU_KM) : 0;
      b.points.forEach((p, i) => {
        if (stretch) v.set(...p).multiplyScalar(stretch);
        else this.draw(p, v);
        a.setXYZ(i, v.x, v.y, v.z);
      });
      a.needsUpdate = true;
    }
    for (const { points, at } of this.belts) {
      const a = points.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) {
        this.draw([at[i * 3], at[i * 3 + 1], at[i * 3 + 2]], v);
        a.setXYZ(i, v.x, v.y, v.z);
      }
      a.needsUpdate = true;
    }
    for (const s of this.smalls) s.mesh.scale.setScalar(this.sizeOf(s.spec.radius));
  }
  private onScreen(at: THREE.Vector3, radius: number) {
    const p = at.clone().sub(this.target).sub(this.cam.position);
    const depth = p.dot(this.cam.getWorldDirection(new V()));
    const v = at.clone().sub(this.target).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h, r: ((radius / Math.max(depth, 1e-9)) * this.size.h) / 2 / Math.tan((this.cam.fov * Math.PI) / 360), front: depth > 0, depth };
  }

  private frame = (now: number) => {
    if (this.gone) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    this.time += this.rate * dt * 1000;
    if (this.real !== this.wantReal) {
      this.real = this.wantReal > this.real ? Math.min(this.wantReal, this.real + dt / 2.2) : Math.max(this.wantReal, this.real - dt / 2.2);
      this.lay();
    }
    const ball = (id: BodyId) => this.balls.get(id)!;
    const earthAt = placeOf('earth', this.time).at;
    for (const b of this.balls.values()) {
      const { at } = placeOf(b.id, this.time);
      if (b.id === 'moon') {
        const out = new V(at[0] - earthAt[0], at[1] - earthAt[1], at[2] - earthAt[2]);
        b.at.copy(ball('earth').at).add(out.multiplyScalar(this.moonOrbit(ball('earth').radius, 0.4, 384_400) / (384_400 / AU_KM)));
      } else this.draw(at, b.at);
      // Above one turn a second the spin would only flicker.
      const day = Math.abs(bodyOf(b.id).siderealRotationPeriodS);
      b.spin.rotation.y += Math.min((this.rate / day) * Math.PI * 2, 0.5) * dt;
    }

    const goal = this.focus ? ball(this.focus).at : new V();
    this.leg = Math.min(1, this.leg + dt / 1.8);
    if (this.turning) {
      const turn = Math.atan2(goal.z, goal.x) + 0.75 - this.heading;
      const ease = 1 - Math.exp(-dt * 2.4);
      this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease;
      this.pitch += (0.3 - this.pitch) * ease;
      if (this.leg === 1 && Math.abs(Math.sin(turn)) < 0.02) this.turning = false;
    }
    const k = this.leg * this.leg * (3 - 2 * this.leg);
    this.target.lerpVectors(this.from, goal, k);
    const narrow = Math.max(1, 1.25 / this.cam.aspect);
    // A planet with moons is framed with them close by; the overview holds the orbit of Neptune.
    const want = (this.focus ? ball(this.focus).radius * (this.focus === 'saturn' ? 9 : 6) : AU * 30.1 ** (0.45 + 0.55 * this.real) * 2.35) * narrow * this.zoom;
    this.distance = Math.exp(THREE.MathUtils.lerp(Math.log(this.distance), Math.log(want), 1 - Math.exp(-dt * (this.leg < 1 ? 2.6 : 7))));
    const { w, h } = this.size;
    this.cam.position.set(...behind(this.heading, this.pitch)).multiplyScalar(this.distance);
    this.cam.near = this.distance * 0.002;
    this.cam.far = 2e5;
    this.cam.setViewOffset(w, h, (this.room.right - this.room.left) / 2, this.room.bottom / 2, w, h);
    this.cam.lookAt(0, 0, 0);
    this.cam.updateMatrixWorld();

    // Everything is placed relative to the target, so nothing trembles next to a small world.
    for (const b of this.balls.values()) {
      b.group.position.copy(b.at).sub(this.target);
      if (b.path) b.path.position.copy(b.id === 'moon' ? ball('earth').at : this.scene.position).sub(this.target);
    }
    const order = new Map<BodyId, number>();
    for (const s of this.smalls) {
      const parent = ball(s.spec.parent);
      const n = order.get(s.spec.parent) ?? 0;
      order.set(s.spec.parent, n + 1);
      const r = this.moonOrbit(parent.radius, n + (s.spec.parent === 'saturn' ? 1.4 : 0), s.spec.km);
      const a = (this.time / 86_400_000 / s.spec.days) * Math.PI * 2 + n * 1.9;
      const tilt = new THREE.Euler(0, 0, -bodyOf(s.spec.parent).axialTiltRad);
      s.at.set(Math.cos(a) * r, 0, -Math.sin(a) * r).applyEuler(tilt).add(parent.at);
      s.mesh.position.copy(s.at).sub(this.target);
      s.ring.position.copy(parent.at).sub(this.target);
      s.ring.rotation.copy(tilt);
      s.ring.scale.setScalar(r);
      s.ring.visible = s.mesh.visible = this.focus === s.spec.parent;
    }
    const sun = ball('sun');
    this.light.position.copy(sun.group.position);
    this.glow.position.copy(sun.group.position);
    this.glow.scale.setScalar(Math.max(sun.radius * 5.5, sun.group.position.distanceTo(this.cam.position) * 0.05));
    for (const b of this.belts) {
      b.points.position.copy(this.target).negate();
      b.points.rotation.y = (this.time / 31_557_600_000 / b.period) * Math.PI * 2;
    }
    this.stars.position.copy(this.cam.position);
    this.name();
    this.quality.watch(dt);
    this.renderer.render(this.scene, this.cam);
  };
  /** Moves the name tags. The chosen body comes first, then the larger ones; a tag that would cover another hides. */
  private name() {
    const taken: Array<[number, number, number]> = [];
    const put = (key: string, at: THREE.Vector3, radius: number, show: boolean) => {
      const el = this.tags.get(key);
      if (!el) return;
      const s = this.onScreen(at, radius);
      const x = s.x + Math.min(s.r * 0.75, 260) + 9;
      const y = s.y - Math.min(s.r * 0.75, 260);
      const wide = el.offsetWidth || 60;
      const ok = show && s.front && x > 0 && x < this.size.w - 20 - (y < this.size.h * 0.7 ? this.room.right : 0) && y > 10 && y < this.size.h - 10
        && !taken.some(([tx, ty, tw]) => Math.abs(ty - y) < 22 && x < tx + tw && tx < x + wide);
      el.style.visibility = ok ? 'visible' : 'hidden';
      if (!ok) return;
      taken.push([x, y, wide]);
      el.style.transform = `translate(${x}px, ${y}px) translateY(-50%)`;
      const dot = el.firstElementChild as HTMLElement;
      dot.style.display = s.r < 2.5 ? 'block' : 'none';
    };
    const list = [...this.balls.values()].sort((a, b) => Number(b.id === this.focus) - Number(a.id === this.focus) || Number(b.id === 'sun') - Number(a.id === 'sun') || b.radius - a.radius);
    const near = this.focus === 'earth' || this.focus === 'moon';
    for (const b of list) put(b.id, b.at, b.radius, b.id !== 'moon' || near);
    for (const s of this.smalls) put(s.spec.name, s.at, this.sizeOf(s.spec.radius), s.mesh.visible);
  }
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
