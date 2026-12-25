import * as THREE from 'three';
import { bell, disc, lathe, makePlume, mesh, ring, strut, type Mats } from '../flight/craft';
import { buildCanopy } from '../flight/parachute';
import { clamp } from '../sim/artemis2/constants';
import type { Stage } from '../sim/world/stage';

export interface EntryModel {
  root: THREE.Group;
  pose(m: Stage, craft: THREE.Group, clock: number, dt: number): void;
  /** The heat shield is gone and the rover can be seen. */
  bare(): boolean;
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Hot gas in front of a 4.5 m heat shield that faces -y. */
export function makeGlow() {
  return new THREE.Mesh(
    new THREE.SphereGeometry(3.1, 48, 32).scale(1, 1.9, 1),
    new THREE.ShaderMaterial({
      uniforms: { uP: { value: 0 }, uT: { value: 0 } },
      vertexShader: 'varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uP, uT; varying vec3 vP; varying vec3 vN;
        void main() {
          float front = smoothstep(2.5, -4.5, vP.y);
          float n = 0.8 + 0.2 * sin(vP.y * 3.0 - uT * 40.0 + sin(atan(vP.x, vP.z) * 7.0) * 2.0);
          float edge = pow(max(0.0, 1.0 - abs(vN.z)), 1.5);
          gl_FragColor = vec4(mix(vec3(2.2, 0.5, 0.12), vec3(3.4, 2.2, 1.5), front * front) * n, uP * front * (0.25 + 0.6 * edge));
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })
  );
}

/** The heat shield falls this long after the parachute opens, s on the screen. */
const SHIELD_AFTER = 3;
/** Entry capsule, 21.5 m parachute and rocket stage of a Mars landing, built here at true size. */
export function buildEntry(m: Mats): EntryModel {
  const root = new THREE.Group();
  // Heat shield down (-y): a 70 degree cone 4.5 m across, covered with tan tiles that char in flight.
  const capsule = new THREE.Group();
  const tiles = document.createElement('canvas');
  tiles.width = 2048;
  tiles.height = 512;
  const c = tiles.getContext('2d')!;
  c.fillStyle = '#a8805a';
  c.fillRect(0, 0, 2048, 512);
  for (let row = 0; row < 7; row++) {
    const n = [6, 12, 18, 24, 30, 36, 36][row];
    for (let i = 0; i < n; i++) {
      const tone = Math.sin(i * 12.9 + row * 78.2) * 43758.5;
      c.fillStyle = `rgba(${(tone - Math.floor(tone)) < 0.5 ? '60,38,22' : '215,175,130'},0.16)`;
      c.fillRect((i / n) * 2048, 512 - (row + 1) * 73, 2048 / n, 73);
      c.fillStyle = 'rgba(70,45,30,0.85)';
      c.fillRect((i / n) * 2048, 512 - (row + 1) * 73, 4, 73);
    }
    c.fillRect(0, 512 - (row + 1) * 73, 2048, 3);
  }
  const map = new THREE.CanvasTexture(tiles);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const tile = new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
  const shield = new THREE.Group();
  const lining = new THREE.MeshStandardMaterial({ color: 0x5a5148, roughness: 0.6, metalness: 0.4, side: THREE.BackSide });
  shield.add(lathe([[0, 0], [0.55, 0.12], [2.18, 0.72], [2.25, 0.78], [2.25, 0.86], [2.2, 0.93]], tile, 96), lathe([[0, 0.06], [0.55, 0.18], [2.18, 0.8], [2.2, 0.93]], lining, 64));
  // White back shell with its seams, thrusters and the lid over the parachute.
  const back = new THREE.Group();
  back.add(lathe([[2.22, 0.95], [2.16, 1.02], [1.62, 1.98], [1.16, 2.5], [0.78, 2.62]], m.paint, 96), lathe([[2.18, 0.98], [1.58, 1.98], [1.12, 2.46], [0.78, 2.58]], lining, 64));
  for (const [r, y] of [[2.23, 0.94], [1.625, 1.98], [1.165, 2.5], [0.78, 2.63]]) back.add(ring(r, y, m.dark, 0.012));
  for (let i = 0; i < 8; i++) {
    const a = (Math.floor(i / 2) / 4) * Math.PI * 2 + Math.PI / 4 + (i % 2 ? 0.09 : -0.09);
    const jet = bell(0.07, 0.03, 0.1, m.dark);
    jet.position.set(Math.cos(a) * 1.86, 1.62, Math.sin(a) * 1.86);
    jet.quaternion.setFromUnitVectors(v(0, -1, 0), v(Math.cos(a), 0.35, Math.sin(a)).normalize());
    back.add(jet);
  }
  const lid = new THREE.Group();
  lid.add(lathe([[0.78, 2.62], [0.6, 2.86], [0, 2.92]], m.paint, 48));
  capsule.add(shield, back, lid);
  const glow = makeGlow();
  glow.position.y = 3.4;
  capsule.add(glow);

  // Disc, gap and band, as on every NASA Mars parachute. The pattern is like Perseverance's, without its hidden message.
  const canopy = new THREE.Group();
  canopy.add(buildCanopy({
    radius: 7.95, rise: 5.2, hem: 41, knot: 4.6, gores: 80, rings: [[0.07, 0.36], [0.36, 0.66], [0.66, 0.97], [1.12, 1.68]],
    colour: (k, i) => ([1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1][(Math.floor(k / 5) + i * 5) % 16] ? 0xf0ebe0 : 0xc9421a),
  }));
  // Three straps from the edge of the shell to the knot.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    canopy.add(strut(v(Math.cos(a) * 0.78, 2.6, Math.sin(a) * 0.78), v(0, 4.6, 0), 0.03, m.paint));
  }

  // Rocket stage: frame, tanks and eight engines in pairs.
  const stage = new THREE.Group();
  const plumes: Array<ReturnType<typeof makePlume>> = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const arm = new THREE.Group();
    arm.add(strut(v(0, 3.2, 0), v(1.7, 3.05, 0), 0.09, m.paint), strut(v(0, 3.9, 0), v(1.6, 3.1, 0), 0.05, m.steel));
    for (const z of [-0.28, 0.28]) {
      const e = bell(0.16, 0.05, 0.42, m.nozzle);
      e.position.set(1.75, 2.72, z);
      e.rotation.z = 0.3;
      const p = makePlume(0.15, 3.4, 0xffe2c0, 0xff9a5a);
      p.mesh.position.set(1.8, 2.55, z);
      p.mesh.rotation.z = 0.3;
      plumes.push(p);
      arm.add(e, p.mesh);
    }
    arm.rotation.y = -a;
    stage.add(arm);
    const tank = mesh(new THREE.SphereGeometry(0.42, 24, 16), i % 2 ? m.gold : m.foil, 3.55);
    tank.position.x = Math.cos(a + 0.78) * 0.72;
    tank.position.z = Math.sin(a + 0.78) * 0.72;
    stage.add(tank);
  }
  stage.add(disc(0.8, 3.2, m.dark), disc(0.8, 3.2, m.dark, false));
  const cords = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    cords.add(strut(v(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5), v(Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6), 0.012, m.dark));
  }
  root.add(capsule, canopy, stage, cords);
  let open = 0;
  let drop = 0;
  /** Seconds since the rover was cut loose. */
  let away = 0;
  /** Seconds since the parachute opened, and since the rover fell out of the back shell. */
  let hung = 0;
  let left = 0;
  return {
    root,
    bare: () => hung > SHIELD_AFTER,
    pose(s, craft, clock, dt) {
      if (s.dress === 'ship' || (s.landed && (drop < 1 || away > 9))) {
        root.visible = false;
        open = drop = away = hung = left = 0;
        return;
      }
      root.visible = true;
      // Once the wheels are down the cords are cut and the empty stage flies off to crash far away.
      away = s.landed && !s.wreck ? away + dt : 0;
      root.position.copy(craft.position);
      root.quaternion.copy(craft.quaternion);
      if (away > 0) {
        root.position.x += 3 * away * away;
        root.position.y += 2.4 * away * away;
        root.rotateZ(-Math.min(0.6, away * 0.4));
      }
      hung = s.dress === 'chute' ? hung + dt : s.dress === 'capsule' ? 0 : hung;
      left = s.dress === 'crane' ? left + dt : 0;
      // First the lid goes, then the heat shield. At last the rover drops out and the shell stays on the parachute.
      const fall = Math.max(0, hung - SHIELD_AFTER);
      shield.position.set(0, -2.5 * fall * fall, 0);
      shield.rotation.z = 0.3 * fall;
      shield.visible = fall < 5 && !left;
      lid.position.y = 20 * hung;
      lid.visible = hung < 2.5 && !left;
      const gone = left > 0;
      capsule.visible = canopy.visible = left < 3.5;
      canopy.visible &&= s.dress !== 'capsule';
      capsule.position.y = canopy.position.y = 14 * left * left;
      stage.visible = gone;
      cords.visible = gone && !away;
      open = s.dress === 'capsule' ? 0 : Math.min(1, open + dt * 1.4);
      canopy.scale.set(0.12 + 0.88 * open, 1, 0.12 + 0.88 * open);
      const speed = Math.hypot(...s.craft.v);
      const q = s.body.density(s.craft.p) * speed ** 3;
      glow.visible = s.dress === 'capsule';
      glow.material.uniforms.uP.value = clamp(q / 4e8, 0, 1);
      glow.material.uniforms.uT.value = clock;
      plumes.forEach((p) => p.set(away ? 0.8 : s.dress === 'crane' ? s.craft.throttle : 0, 1, clock));
      // The rover hangs 7.6 m below the stage once it is lowered.
      drop = s.dress === 'crane' && s.clearance < 26 ? Math.min(1, drop + dt / 6) : drop;
      stage.position.y = drop * 6.4;
      cords.position.y = 1.4;
      cords.scale.y = 1.7 + drop * 6.4;
    },
  };
}
