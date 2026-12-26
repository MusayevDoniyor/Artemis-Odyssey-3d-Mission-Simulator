import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { buildOrion, materials } from '../flight/craft';
import { behind, MouseLook } from '../game/look';
import { PhotoCamera } from '../game/photo';
import { Quality } from '../game/quality';
import { settings } from '../game/settings';
import { roomLight, warm, warmBloom } from '../game/warm';
import { getSharedGLTFLoader } from '../flight/loader';
import { clamp } from '../sim/artemis2/constants';
import { FLAT } from '../sim/lunar/mission';
import { WORLDS, type World } from '../sim/world/worlds';
import { buildEntry, type EntryModel } from './entry';
import { buildLander, type LanderModel } from './lander';
import { LOOKS, type Look } from './looks';
import { loadFlag } from '../hangar/flags';
import { loadLivery } from '../hangar/livery';
import { letters } from '../hangar/paint';
import { buildArray, buildBags, buildDust, buildFlag, buildGate, buildPrints, buildRock, buildTracks, buildTubes, buildMound, PRINTS, Spray, TRACKS } from './props';
import { loadApollo } from './apollo';
import { buildCrewRover, buildStrider, dressPerseverance, type RoverModel, type Work } from './rovers';
import type { LandingSite } from './site';
import { buildSky, type Sky } from './sky';
import { dressSuit, rigSuit, type Suit } from './suit';
import type { Stage, View } from '../sim/world/stage';
import type { Ground } from '../sim/lunar/ground';
import type { Rover, RoverSpec } from '../sim/world/rover';
import { GATE_WIDTH, SAMPLE_TIME, wrap, type Race, type Surface } from '../sim/world/surface';
import { skyDirection, Terrain } from './terrain';

const UP = new THREE.Vector3(0, 1, 0);
const EYE = 1.72;

type Shot = 'title' | View;

/** Everything seen on and above a world: real relief, craft, rover, crew mate, sky. */
export class MoonScene {
  /** Shifts the picture right by this share of the width, to leave room for text. */
  offset = 0;
  onGraphicsLost: (() => void) | null = null;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(46, 1, 1, 6_000_000);
  private sky: Sky | null = null;
  private look: Look = LOOKS.moon;
  private world: World = WORLDS.moon;
  private sun = new THREE.DirectionalLight(0xfff4e6, 3.6);
  private bounce = new THREE.HemisphereLight(0x0a0c10, 0x9a948a, 0.9);
  private craft = new THREE.Group();
  private model!: LanderModel;
  private orion!: THREE.Group;
  private crew!: THREE.Object3D;
  private rock!: THREE.Group;
  private flag!: THREE.Object3D;
  private race: Race | null = null;
  private gates: Array<ReturnType<typeof buildGate>> = [];
  private dust!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private prints!: THREE.InstancedMesh;
  private printCount = 0;
  private printAt = 0;
  private rovers!: { crew: RoverModel; strider: RoverModel; robot: RoverModel | null };
  /** Throws the light of the lamps on models; the ground works out its own. */
  private lamp = new THREE.SpotLight(0xfff6e6, 0, 60, 0.5, 0.5, 1);
  private spray = new Spray();
  private finds: THREE.Group[] = [];
  private relic: THREE.Group | null = null;
  /** How far the camera has moved back to show the open parachute, 0 to 1. */
  private wide = 0;
  private mound!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private tracked: Rover | null = null;
  private entry: EntryModel | null = null;
  private tracks!: THREE.InstancedMesh;
  private trackCount = 0;
  private trackAt = 0;
  private array!: THREE.Group;
  private bags!: THREE.Group;
  private tubes!: THREE.Group;
  private terrain: Terrain | null = null;
  private night = false;
  private sunDir = new THREE.Vector3();
  private seen: Stage | null = null;
  private shot: Shot | null = null;
  private eye = new THREE.Vector3();
  private aimAt = new THREE.Vector3();
  private clock = 0;
  /** Length of this frame, s. */
  private moment = 0;
  private tilt = 0;
  private heading = -0.6;
  private pitch = 0.12;
  private zoom = 1;
  private bob = 0;
  private disposed = false;
  private size = { w: 0, h: 0 };
  /** Bearing the chase camera is turned away from the rover's nose. */
  private aside = 0;
  /** Last frame was seen from inside. */
  private within = false;
  /** Bearing the camera faces on foot and while landing. The keys move relative to it. */
  bearing = 0;
  /** Looks through the eyes of the astronaut, the driver or the pilot. */
  first = false;
  /** Raises the astronaut's eyes with the mouse, and turns the body too when seen from inside. */
  onLook: ((dx: number, dy: number) => void) | null = null;
  private me!: Suit;
  readonly mouse: MouseLook;
  readonly photo: PhotoCamera;
  private quality: Quality;
  private bloom: UnrealBloomPass;
  private room: Promise<THREE.Texture>;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
    this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.35, 0.5, 1.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.quality = new Quality(this.renderer, { composer: this.composer, bloom: this.bloom, sun: this.sun }, () => this.resize(this.size.w, this.size.h));
    // Sized before the heavy work starts: later the page would have to wait for the graphics card.
    this.resize(canvas.clientWidth, canvas.clientHeight);
    this.room = roomLight(this.renderer);
    this.scene.environmentIntensity = 0.12;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.05;
    Object.assign(this.sun.shadow.camera, { left: -13, right: 13, top: 22, bottom: -22, near: 1, far: 160 });
    this.scene.add(this.sun, this.sun.target, this.bounce, this.craft, this.lamp, this.lamp.target, this.spray.points);
    // Browsers keep GPU memory of closed pages for a while; repeated reloads would exhaust small GPUs.
    window.addEventListener('pagehide', this.release);
    window.addEventListener('pageshow', this.onShow);
    canvas.addEventListener('webglcontextlost', this.onLost);
    this.mouse = new MouseLook(canvas);
    this.mouse.onMove = this.onMove;
    let eyes = false;
    this.photo = new PhotoCamera(this.cam, canvas, this.mouse, (on) => {
      if (on) eyes = this.first;
      this.first = !on && eyes;
      this.quality.sharpen(on);
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  /** Loads the models shared by every world. */
  async load(robot = false): Promise<void> {
    const m = materials();
    const loader = getSharedGLTFLoader();
    const looks = { rover: loadLivery('rover'), robot: loadLivery('robot'), suit: loadLivery('suit'), rocket: loadLivery('sls') };
    const [orion, suit, perseverance] = await Promise.all([
      buildOrion(m), loader.loadAsync('/assets/moon/z2_suit.glb'), robot ? loader.loadAsync('/assets/crafts/perseverance.glb') : null,
      letters(), ...Object.values(looks).map((l) => loadFlag(l.flag)),
    ]);
    if (this.disposed) return;
    this.model = buildLander(m);
    this.craft.add(this.model.root);
    this.orion = orion;
    this.crew = dressSuit(suit.scene, looks.suit);
    this.rovers = { crew: buildCrewRover(m, this.crew, looks.rover), strider: buildStrider(m, looks.robot), robot: perseverance ? dressPerseverance(perseverance.scene, perseverance.animations) : null };
    if (robot) {
      this.entry = buildEntry(m);
      this.scene.add(this.entry.root);
    }
    this.me = rigSuit(this.crew);
    this.rock = buildRock();
    this.flag = buildFlag(m.steel, looks.rocket.flag);
    this.dust = buildDust();
    this.prints = buildPrints();
    this.tracks = buildTracks();
    this.array = buildArray(m.cells, m.steel);
    this.bags = buildBags();
    this.tubes = buildTubes(m.steel);
    this.scene.add(this.orion, this.crew, this.me.root, this.rock, this.flag, this.dust, this.prints, this.tracks, this.array, this.bags, this.tubes, this.rovers.crew.root, this.rovers.strider.root);
    this.finds = [0, 1, 2].map(() => this.rock.clone());
    this.mound = buildMound();
    this.scene.add(this.mound, ...this.finds);
    if (this.rovers.robot) this.scene.add(this.rovers.robot.root);
    // The models compile while the ground is still downloading.
    void this.warm();
  }
  /** The lower half of an Apollo lander, for the places where one stands. */
  async loadRelic(): Promise<void> {
    if (this.relic) return;
    const relic = await loadApollo(true);
    if (this.disposed || this.relic) return;
    this.relic = relic;
    this.scene.add(relic);
  }
  /** Prepares everything in the scene for drawing without freezing the page. */
  async warm(): Promise<void> {
    this.scene.environment = await this.room;
    if (this.disposed) return;
    const target = this.composer.readBuffer;
    await Promise.all([warmBloom(this.renderer, this.bloom), warm(this.renderer, target, this.scene, this.cam)]);
  }
  /** Replaces the ground and sky. The memory of the previous world is given back first. */
  show(land: LandingSite): void {
    if (this.disposed) return;
    if (this.terrain) {
      this.scene.remove(this.terrain.mesh);
      this.terrain.dispose();
    }
    if (this.sky) {
      this.scene.remove(this.sky.near, this.sky.globe);
      this.sky.dispose();
    }
    this.world = WORLDS[land.file.world ?? 'moon'];
    this.look = LOOKS[this.world.id];
    this.sunDir = skyDirection(land.file.sun);
    this.sky = buildSky(land, this.sunDir);
    this.terrain = new Terrain(land, this.sky.globe.material.uniforms.uMap.value);
    this.scene.add(this.sky.near, this.sky.globe, this.terrain.mesh);
    this.cam.far = this.world.radius * 4;
    const { soil, sky } = this.look;
    this.bounce.groundColor.setRGB(soil[0] * 0.33, soil[1] * 0.33, soil[2] * 0.3);
    if (sky) this.bounce.color.setRGB(...sky.low);
    else this.bounce.color.set(0x0a0c10);
    this.night = this.sunDir.y < 0;
    const dim = this.night ? 0.12 : 1;
    this.bounce.intensity = (sky ? 1.6 : 0.9) * dim;
    this.scene.environmentIntensity = sky && !this.night ? 0.4 : 0.12 * (this.night ? 0.5 : 1);
    if (this.night) {
      const u = this.terrain.uniforms;
      u.uFill.value *= sky ? 0.06 : 0.6;
      u.uSky.value.multiplyScalar(0.03);
    }
    this.dust.material.uniforms.uC.value.setRGB(soil[0] * 0.6, soil[1] * 0.6, soil[2] * 0.6);
    this.mound.material.color.setRGB(soil[0] * 0.2, soil[1] * 0.2, soil[2] * 0.2);
    this.rock.traverse((o) => { if (o instanceof THREE.Mesh) o.material.color.setRGB(soil[0] * 0.27, soil[1] * 0.27, soil[2] * 0.27); });
    this.seen = null;
  }

  resize(w: number, h: number) {
    const width = Math.floor(w * this.renderer.getPixelRatio());
    if (w < 2 || h < 2 || (w === this.size.w && h === this.size.h && this.canvas.width === width)) return;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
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
  /** Mouse right turns the view right. */
  private onMove = (right: number, down: number) => {
    if (this.shot === 'walk') {
      this.bearing += right;
      this.onLook?.(right, -down);
      return;
    }
    if (this.shot === 'ride') this.aside = wrap(this.aside + right);
    else if (this.shot === 'land') this.bearing += right;
    else this.heading += right;
    this.pitch = clamp(this.pitch + down, this.shot === 'land' ? -0.4 : -0.2, 1.2);
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.001), 0.6, 2.2);
  };

  /** Screen position of a point, in pixels. `front` is false when it lies behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number; front: boolean } {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(this.cam.matrixWorldInverse);
    const front = p.z < 0;
    p.applyMatrix4(this.cam.projectionMatrix);
    return { x: ((p.x + 1) / 2) * this.size.w, y: ((1 - p.y) / 2) * this.size.h, front };
  }

  swapView() {
    this.first = !this.first;
    this.aside = 0;
  }
  /** Bearing at the middle of the picture. */
  facing(s: Surface): number {
    return s.riding ? s.rover.yaw + this.aside : this.inside(s) ? s.walker.yaw : this.bearing;
  }

  // ------------------------------------------------------------ frame

  update(m: Stage, dt: number, title: boolean) {
    const { terrain, sky } = this;
    if (this.disposed || !terrain || !sky) return;
    this.clock += dt;
    this.moment = dt;
    if (m !== this.seen) this.begin(m);
    const c = m.craft;
    const { ground } = m.site;
    const { high, landed } = m;

    this.craft.position.set(...c.p);
    this.craft.quaternion.setFromUnitVectors(UP, new THREE.Vector3(...c.axis));
    if (m.wreck === 'tipped' && landed) {
      this.tilt = Math.min(1.36, this.tilt + dt * (0.12 + this.tilt * 1.5));
      const [x, z] = landed;
      const fall = new THREE.Vector3(ground.height(x - 4, z) - ground.height(x + 4, z), 0, ground.height(x, z - 4) - ground.height(x, z + 4));
      fall.normalize();
      this.craft.quaternion.setFromAxisAngle(new THREE.Vector3(fall.z, 0, -fall.x), this.tilt);
      this.craft.position.y += this.tilt * 0.8;
    }
    const crushed = m.wreck === 'crushed';
    this.craft.scale.set(1, crushed ? 0.35 : 1, 1);
    if (crushed) this.craft.rotation.z = 0.35;
    this.craft.visible = m.dress === 'ship';
    this.model.root.visible = !(this.first && m.view === 'land' && !title);
    this.entry?.pose(m, this.craft, this.clock, dt);

    const air = m.clearance;
    this.model.plumes.forEach((p) => p.set(m.dress === 'ship' ? c.throttle * (0.5 + 0.5 * c.throttle) : 0, 1, this.clock));
    this.orion.visible = m.orion;
    if (m.orion) {
      // Orion waits nose down above the lander's docking port.
      this.orion.position.set(c.p[0], c.p[1] + m.vehicle.height + m.gap + 8.1, c.p[2]);
      this.orion.rotation.set(Math.PI, 0.4, 0);
    }
    const [ux, uz] = high ? [0, 0] : m.body.under(c.p);

    // Blowing dust, thicker as the engines come close to the ground.
    const blast = high ? 0 : clamp(1 - air / 38, 0, 1) * (c.throttle > 0 ? 1 : 0);
    this.dust.visible = blast > 0.01;
    this.dust.position.set(ux, ground.height(ux, uz) + 0.25, uz);
    this.dust.material.uniforms.uT.value = this.clock;
    this.dust.material.uniforms.uP.value = blast;

    this.surface(m, title);

    const u = terrain.uniforms;
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(this.craft.quaternion);
    if (high || m.dress !== 'ship') u.uCasterA.value.y = u.uCasterB.value.y = -1e8;
    else {
      const p = this.craft.position;
      u.uCasterA.value.set(p.x + axis.x * 4, p.y + axis.y * 4, p.z + axis.z * 4, 3.1);
      u.uCasterB.value.set(p.x + axis.x * 12.4, p.y + axis.y * 12.4, p.z + axis.z * 12.4);
    }
    u.uBlast.value = landed && m.dress === 'ship' ? 1 : blast;
    const spot = m.ring ?? [ux, uz];
    u.uRing.value.set(spot[0], spot[1], m.vehicle.legRadius + 1.2, m.ring ? 1 : 0);
    u.uSteep.value = m.ring && terrain.slope(spot[0], spot[1], m.vehicle.legRadius) >= FLAT ? 1 : 0;
    const out = m.surface;
    const riding = m.view === 'ride' && out;
    if (riding) u.uLamp.value.set(out.rover.x, out.rover.y + 2.4, out.rover.z, 0.1);
    else if (m.view === 'walk' && out) u.uLamp.value.set(out.walker.x, ground.height(out.walker.x, out.walker.z) + out.walker.hop + EYE, out.walker.z, 0.1);
    else if (m.guided || (landed && !m.wreck)) u.uLamp.value.set(ux, c.p[1] + 6.4, uz, 0.12);
    else u.uLamp.value.w = 0;

    this.camera(m, dt, title, ux, uz);
    this.photo.place(this.aimAt, high ? undefined : (x, z) => ground.height(x, z) + 0.25);

    // Sunlight on whatever is watched fades when the ground around it lies in shadow.
    const focus = riding ? new THREE.Vector3(out.rover.x, out.rover.y, out.rover.z) : this.craft.position.clone().addScaledVector(axis, 7);
    const near = high ? 1 : THREE.MathUtils.lerp(ground.light?.(focus.x, focus.z) ?? 1, 1, riding ? 0 : clamp((air - 10) / 60, 0, 1));
    this.sun.intensity = this.night && !high ? 0 : (this.look.sky ? (this.world.id === 'venus' ? 0.5 : 2.4) : 3.6) * near;
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 80);
    sky.near.position.copy(this.cam.position);
    if (this.world.air) {
      const up = Math.max(0, m.body.altitude([this.cam.position.x, this.cam.position.y, this.cam.position.z]));
      const share = high || this.night ? 0 : Math.exp(-up / (this.world.air.scale * 1.6));
      sky.daylight(share);
      u.uDaylight.value = share;
    }
    terrain.update(this.cam);
    this.quality.watch(dt);
    this.composer.render();
    this.photo.drawn();
  }

  private begin(m: Stage) {
    this.seen = m;
    this.shot = null;
    this.tilt = 0;
    this.printCount = this.prints.count = this.printAt = 0;
    this.trackCount = this.tracks.count = 0;
    this.tracked = null;
    this.mound.visible = false;
    this.flag.rotation.x = 0;
    this.heading = -0.6;
    this.pitch = 0.12;
    this.zoom = 1;
    this.aside = 0;
    this.bearing = m.surface?.walker.yaw ?? 0;
  }

  /** Stands the flags of a race on the ground and colours the next gate. */
  private setGates(s: Surface, ground: Ground) {
    if (s.race !== this.race) {
      for (const g of this.gates) g.root.removeFromParent();
      this.race = s.race;
      this.gates = (s.race?.gates ?? []).map(([x, z], i) => {
        const gate = buildGate(GATE_WIDTH);
        const way = s.race!.ways[i];
        const y = ground.height(x, z);
        gate.root.position.set(x, y, z);
        gate.root.rotation.y = -way;
        for (const p of gate.poles) p.position.y = ground.height(x - Math.sin(way) * p.position.z, z + Math.cos(way) * p.position.z) - y;
        this.scene.add(gate.root);
        return gate;
      });
    }
    this.gates.forEach((g, i) => {
      g.root.visible = !s.race!.done && i >= s.race!.next;
      g.light(i === s.race!.next);
      g.poles.forEach((p, k) => { p.rotation.z += ((s.race!.poles[i * 2 + k].down ? -1.5 : 0) - p.rotation.z) * Math.min(1, 5 * this.moment); });
    });
  }
  /** Presses a mark into the ground, lying along its slope. */
  private stamp(on: THREE.InstancedMesh, i: number, x: number, z: number, yaw: number, ground: Stage['site']['ground']) {
    const o = new THREE.Object3D();
    o.position.set(x, ground.height(x, z) + 0.015, z);
    const n = new THREE.Vector3(ground.height(x - 1, z) - ground.height(x + 1, z), 2, ground.height(x, z - 1) - ground.height(x, z + 1)).normalize();
    o.quaternion.setFromUnitVectors(UP, n).multiply(new THREE.Quaternion().setFromAxisAngle(UP, -yaw));
    o.updateMatrix();
    on.setMatrixAt(i, o.matrix);
    on.instanceMatrix.needsUpdate = true;
  }

  private surface(m: Stage, title: boolean) {
    const { ground } = m.site;
    const s = m.surface;
    const u = this.terrain!.uniforms;
    const old = m.relic;
    if (this.relic) this.relic.visible = !!old && !m.high;
    if (this.relic && old) {
      // Stands on its four pads, along the slope between them.
      const [e, w, n, f] = [[4.6, 0], [-4.6, 0], [0, 4.6], [0, -4.6]].map(([x, z]) => ground.height(old.x + x, old.z + z));
      this.relic.position.set(old.x, (e + w + n + f) / 4, old.z);
      this.relic.quaternion.setFromUnitVectors(UP, new THREE.Vector3(w - e, 9.2, f - n).normalize());
    }
    const out = !!s && !!m.landed && !m.high && (!title || !s.manned);
    const crewed = out && s.manned;
    this.crew.visible = this.flag.visible = !!crewed && m.view !== 'climb';
    const afoot = !!crewed && !title && (s.remote ? !s.seated : m.view === 'walk');
    this.me.root.visible = afoot && (s.remote || !this.inside(s));
    u.uMeA.value.y = u.uMeB.value.y = -1e8;
    this.prints.visible = this.tracks.visible = out;
    this.rock.visible = this.array.visible = this.bags.visible = this.tubes.visible = false;
    this.rovers.crew.root.visible = !!crewed;
    const units = s ? [s, ...(s.other ? [s.other] : [])] : [];
    this.rovers.strider.root.visible = out && units.some((o) => o.spec.legs);
    for (const f of this.finds) f.visible = false;
    u.uParkA.value.y = u.uParkB.value.y = -1e8;
    for (const b of u.uBeam.value) b.w = 0;
    this.lamp.intensity = 0;
    this.spray.points.visible = out;
    const { robot } = this.rovers;
    if (robot) {
      robot.root.visible = (out && s.spec.lapse > 1) || (!m.landed && (m.dress === 'crane' || !!this.entry?.bare()));
      robot.root.position.copy(this.craft.position);
      robot.root.quaternion.copy(this.craft.quaternion);
    }
    u.uCrewA.value.y = u.uCrewB.value.y = -1e8;
    if (!out || !m.landed) return;
    const taken = 1 - s.sampling / SAMPLE_TIME;
    const work: Work | null = s.drill ? { depth: s.drill.depth / s.drill.target, on: s.drill.running, clock: this.clock }
      : s.sampling > 0 ? { depth: 0.4 * Math.sin(taken * Math.PI), on: taken > 0.25 && taken < 0.85, clock: this.clock } : null;
    for (const { spec, rover } of units) {
      const model = spec.legs ? this.rovers.strider : spec.crewed ? this.rovers.crew : robot!;
      model.pose(rover, spec, spec.crewed && (s.remote ? s.seated : s.riding && !this.first), ground, rover === s.rover && s.riding ? work : null);
    }
    const r = s.rover;
    this.dig(s, work, ground);
    this.shine(s, units, ground);
    if (r !== this.tracked) {
      this.tracked = r;
      this.trackAt = r.odometer;
    }
    this.throwDust(s, r, work, ground);
    s.finds.forEach((f, i) => {
      const o = this.finds[i];
      o.visible = true;
      o.position.set(f.x, ground.height(f.x, f.z) + 0.15, f.z);
      o.rotation.y = i * 2.1;
      o.scale.setScalar(f.done ? 0.6 : 0.95);
    });
    if (!r.airborne && !r.tipped && r.odometer - this.trackAt > 0.55) {
      this.trackAt = r.odometer;
      for (const side of [-1, 1]) {
        const w = side * (s.spec.track / 2);
        this.stamp(this.tracks, this.trackCount % TRACKS, r.x - Math.sin(r.yaw) * w, r.z + Math.cos(r.yaw) * w, r.yaw, ground);
        this.trackCount++;
      }
      this.tracks.count = Math.min(TRACKS, this.trackCount);
    }
    this.setGates(s, ground);
    for (const g of s.goals) {
      const o = g.id === 'rock' || g.id === 'floor' ? this.rock : g.id === 'cache' && g.done ? this.tubes : g.id === 'power' && g.done ? this.array : g.id === 'soil' && g.done ? this.bags : null;
      if (!o) continue;
      o.visible = true;
      o.position.set(g.x, ground.height(g.x, g.z) + (o === this.rock ? 0.18 : 0), g.z);
      if (g.id === 'rock') o.scale.setScalar(g.done ? 0.72 : 1);
      if (g.id === 'floor') o.scale.set(1.3, 0.45, 1.3);
      if (g.id === 'power') o.rotation.y = -Math.atan2(this.sunDir.z, this.sunDir.x);
    }
    // The other rover driver is you: on foot, a shadow under the rover keeps it on the ground.
    u.uCrewA.value.set(r.x + Math.cos(r.yaw) * 0.9, r.y + 0.75, r.z + Math.sin(r.yaw) * 0.9, 0.75);
    u.uCrewB.value.set(r.x - Math.cos(r.yaw) * 0.9, r.y + 0.75, r.z - Math.sin(r.yaw) * 0.9);
    if (s.other) {
      const o = s.other.rover;
      u.uParkA.value.set(o.x + Math.cos(o.yaw) * 0.7, o.y + 0.8 + o.lift, o.z + Math.sin(o.yaw) * 0.7, 0.75);
      u.uParkB.value.set(o.x - Math.cos(o.yaw) * 0.7, o.y + 0.8 + o.lift, o.z - Math.sin(o.yaw) * 0.7);
    }
    if (!s.manned) return;
    const [lx, lz] = m.landed;
    // The crew mate works by the flag.
    const [cx, cz] = s.mate;
    this.crew.position.set(cx, ground.height(cx, cz), cz);
    this.crew.rotation.y = Math.PI / 2 - Math.atan2(lz - cz, lx - cx);
    const { x: fx, z: fz } = s.flag;
    this.flag.position.set(fx, ground.height(fx, fz), fz);
    this.flag.rotation.x += ((s.flag.down ? 1.5 : 0) - this.flag.rotation.x) * Math.min(1, 4 * this.moment);
    const w = s.walker;
    if (afoot) {
      const y = ground.height(w.x, w.z) + w.hop;
      this.me.root.position.set(w.x, y, w.z);
      this.me.root.rotation.y = Math.PI / 2 - w.yaw;
      this.me.pose(w.walked, clamp(Math.hypot(w.vx, w.vz) / 1.6, 0, 1), clamp(w.hop / 0.25, 0, 1), s.riding || !s.sampling ? 0 : clamp(2.6 * Math.sin((1 - s.sampling / SAMPLE_TIME) * Math.PI), 0, 1), this.clock);
      u.uMeA.value.set(w.x, y + 0.35, w.z, 0.3);
      u.uMeB.value.set(w.x, y + 1.55, w.z);
    }
    if (!s.riding && w.hop === 0 && w.walked - this.printAt > 0.62) {
      this.printAt = w.walked;
      const side = this.printCount % 2 ? 0.14 : -0.14;
      const go = Math.atan2(w.vz, w.vx);
      this.stamp(this.prints, this.printCount % PRINTS, w.x - Math.sin(go) * side, w.z + Math.cos(go) * side, go, ground);
      this.printCount++;
      this.prints.count = Math.min(PRINTS, this.printCount);
    }
  }
  /** Points the beams of both vehicles and of the helmet. Beside sunlight a lamp is hardly seen. */
  private shine(s: Surface, units: Array<{ spec: RoverSpec; rover: Rover }>, ground: Ground) {
    const { uBeam, uAim } = this.terrain!.uniforms;
    const set = (i: number, at: THREE.Vector3, aim: THREE.Vector3, power: number, mine: boolean) => {
      const w = power * (1 - 0.8 * (ground.light?.(at.x, at.z) ?? 1));
      uBeam.value[i].set(at.x, at.y, at.z, w);
      uAim.value[i].copy(aim);
      if (!mine) return;
      this.lamp.position.copy(at);
      this.lamp.target.position.copy(at).add(aim);
      this.lamp.intensity = 45 * w;
    };
    units.forEach(({ spec, rover: r }, i) => {
      if (!r.lights) return;
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.roll, -r.yaw, r.pitch, 'YZX'));
      const at = new THREE.Vector3(spec.legs ? 0.9 : 1.7, 1.05 + r.lift, 0).applyQuaternion(turn).add(new THREE.Vector3(r.x, r.y, r.z));
      set(i, at, new THREE.Vector3(1, -0.07, 0).normalize().applyQuaternion(turn), 1.5, s.riding && i === 0);
    });
    if (!s.helmet || !s.manned || (s.remote && s.seated) || (!s.remote && s.riding)) return;
    const w = s.walker;
    const down = Math.min(w.pitch, 0.4) - 0.16;
    const aim = new THREE.Vector3(Math.cos(w.yaw) * Math.cos(down), Math.sin(down), Math.sin(w.yaw) * Math.cos(down));
    set(2, new THREE.Vector3(w.x, ground.height(w.x, w.z) + w.hop + 1.75, w.z).addScaledVector(aim, 0.3), aim, 0.9, !s.riding);
  }
  private throwDust(s: Surface, r: Rover, work: Work | null, ground: Ground) {
    const fast = Math.abs(r.v);
    const { soil } = this.look;
    const k = 0.06 + 0.5 * (ground.light?.(r.x, r.z) ?? 1);
    this.spray.points.material.color.setRGB(soil[0] * k, soil[1] * k, soil[2] * k);
    this.spray.points.material.size = work ? 0.045 : 0.09;
    if (s.riding && !r.airborne && !r.tipped && s.spec.lapse === 1 && r.mode !== 'step' && this.moment > 0) {
      for (let n = fast * 26 * this.moment + Math.random() - 1; n > 0; n--) {
        const side = (Math.random() < 0.5 ? -1 : 1) * (s.spec.track / 2) + (Math.random() - 0.5) * 0.3;
        const back = -Math.sign(r.v) * s.spec.wheelbase * 0.6;
        const [c, d] = [Math.cos(r.yaw), Math.sin(r.yaw)];
        const [x, z] = [r.x + c * back - d * side, r.z + d * back + c * side];
        const kick = -r.v * (0.1 + 0.35 * Math.random());
        this.spray.throw(x, ground.height(x, z) + 0.1, z, c * kick + (Math.random() - 0.5) * 0.7, fast * (0.15 + 0.3 * Math.random()), d * kick + (Math.random() - 0.5) * 0.7);
      }
    }
    this.spray.step(this.moment, s.place.g, !!this.world.air, (x, z) => ground.height(x, z));
  }
  /** Soil comes up around the drill and piles into a small mound. */
  private dig(s: Surface, work: Work | null, ground: Ground) {
    const spot = this.holeOf(s);
    if (!work || !spot) return;
    const [x, z] = spot;
    const y = ground.height(x, z);
    this.mound.visible = true;
    this.mound.position.set(x, y - 0.02, z);
    const big = s.riding ? 0.25 + 0.75 * Math.sqrt(work.depth) : 0.3;
    this.mound.scale.set(big, big, big);
    if (!work.on || this.moment === 0) return;
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 0.3 + 0.5 * Math.random();
      this.spray.throw(x + Math.cos(a) * 0.12, y + 0.08, z + Math.sin(a) * 0.12, Math.cos(a) * v, 0.5 + Math.random() * 0.7, Math.sin(a) * v);
    }
  }
  private holeOf(s: Surface): [number, number] | null {
    if (!s.riding) return [s.walker.x + Math.cos(s.walker.yaw) * 0.75, s.walker.z + Math.sin(s.walker.yaw) * 0.75];
    const hole = (s.spec.legs ? this.rovers.strider : s.spec.crewed ? this.rovers.crew : this.rovers.robot)?.hole;
    if (!hole) return null;
    const { x, z, yaw } = s.rover;
    return [x + Math.cos(yaw) * hole[0] - Math.sin(yaw) * hole[1], z + Math.sin(yaw) * hole[0] + Math.cos(yaw) * hole[1]];
  }
  /** Brings the camera nearer when the ship would stand in its way. Returns the share of the distance that is left. */
  private besideShip(s: Surface, from: THREE.Vector3, eye: THREE.Vector3): number {
    if (!s.keep) return 1;
    const [ox, oz] = [from.x - s.landed[0], from.z - s.landed[1]];
    const [dx, dz] = [eye.x - from.x, eye.z - from.z];
    const a = dx * dx + dz * dz;
    const b = ox * dx + oz * dz;
    const gap = ox * ox + oz * oz - (s.keep + 0.3) ** 2;
    const inside = b * b - a * gap;
    if (a === 0 || gap <= 0 || b >= 0 || inside <= 0) return 1;
    const t = (-b - Math.sqrt(inside)) / a;
    if (t >= 1) return 1;
    // Close behind the vehicle the camera looks from higher up.
    eye.lerpVectors(from, eye, Math.max(t, 0.2));
    eye.y += (1 - t) * 3.2;
    return t;
  }
  /** The photo of Earth is framed through the visor whatever view is chosen. */
  inside(s: Surface): boolean {
    return this.first || (!this.photo.on && !s.riding && s.goal?.id === 'earth' && s.intent.kind !== 'walk');
  }

  private camera(m: Stage, dt: number, title: boolean, ux: number, uz: number) {
    const p = this.craft.position;
    const { ground } = m.site;
    const { high } = m;
    const shot: Shot = title ? 'title' : m.view;
    // On the title page the Mars rover stands where the Moon page shows the tall lander.
    const small = title && m.dress !== 'ship';
    const cut = shot !== this.shot;
    if (cut) {
      this.heading = { title: -2.52, orbit: -0.42, brake: -4.29, land: 0, walk: 0, ride: 0, pad: -5.74, climb: -5.04, wreck: -5.74 }[shot];
      this.pitch = { title: 0.03, orbit: 0.6, brake: 0.16, land: 0, walk: 0, ride: 0.3, pad: 0.05, climb: 0.2, wreck: 0.22 }[shot];
      this.zoom = 1;
      this.aside = 0;
      if (shot === 'land') this.bearing = 0;
      if (shot === 'walk') this.bearing = m.surface!.walker.yaw;
    }
    this.shot = shot;
    const eye = new THREE.Vector3();
    const at = new THREE.Vector3();
    const up = high ? UP.clone() : new THREE.Vector3(...m.body.up(m.craft.p));
    let near = 1;
    if (shot === 'walk') {
      const w = m.surface!.walker;
      const pace = Math.hypot(w.vx, w.vz);
      this.bob += dt * pace * 2.1;
      eye.set(w.x, ground.height(w.x, w.z) + w.hop + EYE + Math.abs(Math.sin(this.bob)) * 0.09 * Math.min(1, pace / 3), w.z);
      at.set(Math.cos(w.yaw) * Math.cos(w.pitch), Math.sin(w.pitch), Math.sin(w.yaw) * Math.cos(w.pitch)).add(eye);
      near = 0.3;
      if (!this.inside(m.surface!)) {
        // Over the shoulder, a little to the right when the mouse is locked, so the goal stays in view.
        // While the astronaut digs, the view goes round to the side.
        const { sampling } = m.surface!;
        const a = this.bearing + (sampling ? 1.1 * clamp(2.6 * Math.sin((1 - sampling / SAMPLE_TIME) * Math.PI), 0, 1) : 0);
        const tilt = w.pitch - 0.22;
        const back = 4.4 * this.zoom;
        const side = this.mouse.locked ? 0.75 : 0;
        const [hx, hy, hz] = [w.x - Math.sin(a) * side, ground.height(w.x, w.z) + w.hop + 1.55, w.z + Math.cos(a) * side];
        eye.set(...behind(a, -tilt)).multiplyScalar(back).add(new THREE.Vector3(hx, hy, hz));
        this.besideShip(m.surface!, new THREE.Vector3(hx, hy, hz), eye);
        at.set(hx + Math.cos(a) * 2, hy + Math.tan(tilt) * 2 + 0.25, hz + Math.sin(a) * 2);
      }
    } else if (shot === 'ride' && this.first) {
      const r = m.surface!.rover;
      if (this.mouse.resting) this.aside *= Math.exp(-dt * Math.min(1.2, Math.abs(r.v) * 0.4));
      // The driver stands at the console; the robot looks from the cameras on its mast.
      const { spec } = m.surface!;
      const seat = spec.legs ? new THREE.Vector3(0.62, 2.12, 0) : spec.crewed ? new THREE.Vector3(-1.12, 2.5, 0) : new THREE.Vector3(0.75, 2.15, 0.55);
      seat.y += r.lift;
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.roll, -r.yaw, r.pitch, 'YZX'));
      eye.copy(seat).applyQuaternion(turn).add(new THREE.Vector3(r.x, r.y, r.z));
      const down = this.pitch - (spec.crewed ? 0.02 : 0.12);
      at.set(Math.cos(this.aside) * Math.cos(down), -Math.sin(down), Math.sin(this.aside) * Math.cos(down)).applyQuaternion(turn).add(eye);
      near = 0.15;
    } else if (shot === 'ride' && (m.surface!.drill || m.surface!.sampling) && this.holeOf(m.surface!)) {
      // Beside the drill, so that the screw and the soil can be seen.
      const r = m.surface!.rover;
      const [x, z] = this.holeOf(m.surface!)!;
      const side = m.surface!.spec.crewed ? 1 : -1;
      const a = r.yaw + side * 0.95 + this.aside;
      at.set(x, ground.height(x, z) + 0.75, z);
      eye.set(x + Math.cos(a) * 3.6 * this.zoom, at.y + 0.3 + Math.sin(this.pitch) * 2.4, z + Math.sin(a) * 3.6 * this.zoom);
      near = 0.2;
    } else if (shot === 'ride') {
      const r = m.surface!.rover;
      // The view swings back behind the rover once it drives and the player has stopped looking around.
      if (this.mouse.resting) this.aside *= Math.exp(-dt * Math.min(1.2, Math.abs(r.v) * 0.4));
      const back = 9 * this.zoom;
      const a = r.yaw + this.aside;
      eye.set(...behind(a, this.pitch)).multiplyScalar(back).add(new THREE.Vector3(r.x, r.y + 1.4, r.z));
      const ahead = 5 * this.besideShip(m.surface!, new THREE.Vector3(r.x, r.y + 1.4, r.z), eye);
      at.set(r.x + Math.cos(a) * ahead, r.y + 1.3, r.z + Math.sin(a) * ahead);
      near = 0.3;
    } else if (shot === 'land') {
      // Worked out for a camera behind the craft, then turned to the bearing the player looks along.
      const [cos, sin] = [Math.cos(this.bearing), Math.sin(this.bearing)];
      const real = m.guided && m.ring ? m.ring : [ux + 30 * cos, uz + 30 * sin];
      const [ox, oz] = [real[0] - p.x, real[1] - p.z];
      const spot = [p.x + ox * cos + oz * sin, p.z - ox * sin + oz * cos];
      const far = clamp(m.clearance / 90, 0, 1);
      eye.set(p.x - (37 + 10 * far) * this.zoom, p.y + 17 + 30 * far, p.z + 13 * far);
      const mid = new THREE.Vector3(spot[0], ground.height(real[0], real[1]), spot[1]);
      at.set(p.x + 6, p.y + 3 - Math.min(m.clearance, 40) * 0.42, p.z).lerp(mid, 0.18 + 0.27 * far * clamp((spot[0] - ux) / 250, 0, 1));
      at.z += 13 * far;
      at.x = Math.max(at.x, eye.x + 20);
      // Keeps the craft in the picture when the ring is almost straight below it.
      at.y = Math.max(at.y - 5 * (1 - far), p.y - 22 - Math.max(0, at.x - p.x));
      eye.y += this.pitch * 45;
      if (this.first) {
        // From the window near the top of the cabin, looking ahead and down as the Apollo pilots did.
        eye.set(p.x + 4.2, p.y + m.vehicle.height * 0.72, p.z);
        at.set(eye.x + Math.cos(this.pitch + 0.55), eye.y - Math.sin(this.pitch + 0.55), eye.z);
      }
      for (const o of [eye, at]) {
        const [dx, dz] = [o.x - p.x, o.z - p.z];
        o.x = p.x + dx * cos - dz * sin;
        o.z = p.z + dx * sin + dz * cos;
      }
      near = this.first ? 0.3 : 3;
    } else {
      const chute = shot === 'brake' && m.dress === 'chute' && !m.landed;
      this.wide = shot === 'brake' ? this.wide + ((chute ? 1 : 0) - this.wide) * (1 - Math.exp(-2.2 * dt)) : 0;
      const reach = { title: small ? 8 : 34, orbit: 50 + m.gap * 0.8, brake: (m.dress === 'ship' ? 40 : 20) + 66 * this.wide, pad: 44, climb: 40, wreck: 38 }[shot] * this.zoom;
      const base = shot === 'pad' ? new THREE.Vector3(ux, ground.height(ux, uz), uz) : p.clone();
      const ahead = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 0, 1)).normalize();
      const right = new THREE.Vector3().crossVectors(ahead, up).normalize();
      const [x, y, z] = behind(this.heading, this.pitch);
      eye.copy(base)
        .addScaledVector(ahead, x * reach)
        .addScaledVector(right, z * reach)
        .addScaledVector(up, y * reach + (small ? 1.4 : 5));
      at.copy(p).addScaledVector(new THREE.Vector3(...m.craft.axis), shot === 'orbit' ? 11 + m.gap * 0.5 : small ? 1 : shot === 'pad' ? 7 - Math.min(m.clearance, 45) * 0.3 : m.dress === 'ship' ? 7 : 1 + 15 * this.wide);
    }
    if (!high && shot !== 'brake' && shot !== 'climb') eye.y = Math.max(eye.y, ground.height(eye.x, eye.z) + (shot === 'walk' || shot === 'ride' ? 1 : 2));
    const view = (this.first && (shot === 'ride' || shot === 'land')) || (shot === 'walk' && this.inside(m.surface!));
    const jump = cut || view || view !== this.within;
    this.within = view;
    const k = jump ? 1 : shot === 'walk' ? 1 - Math.exp(-22 * dt) : 1 - Math.exp(-(shot === 'ride' ? 9 : 6) * dt);
    if (shot === 'brake' || shot === 'climb' || shot === 'orbit') {
      // At orbital speed the camera must ride with the craft, so only the offset is smoothed.
      this.eye.copy(eye);
      this.aimAt.copy(at);
    } else {
      this.eye.lerp(eye, k);
      this.aimAt.lerp(at, k);
    }
    this.cam.up.copy(high || shot === 'walk' || shot === 'land' || shot === 'ride' ? UP : up);
    this.cam.position.copy(this.eye);
    const knock = shot === 'ride' && settings().shake ? m.surface!.shock : 0;
    if (knock > 0) this.cam.position.add(new THREE.Vector3(Math.sin(this.clock * 61), Math.sin(this.clock * 83), Math.sin(this.clock * 71)).multiplyScalar(knock * knock * 0.16));
    this.cam.lookAt(this.aimAt);
    this.cam.near = near;
    this.cam.fov = view ? 68 : shot === 'walk' ? 62 : shot === 'ride' ? 54 : 46;
    const { w, h } = this.size;
    if (this.offset) this.cam.setViewOffset(w, h, -this.offset * w, 0, w, h);
    else this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
  }
}
