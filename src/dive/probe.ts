import * as THREE from 'three';
import { disc, lathe, mesh, ring, sections, strut, tube, type Mats } from '../flight/craft';

/**
 * Galileo's entry probe at true size, metres, nose down (-y). Drawn after NASA's diagram and a photo of the
 * descent module: a 1.26 m shell with 45° sides, 86 cm tall, around a vented instrument ball of 66 cm.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TURN = Math.PI * 2;
/** Middle of the descent module above the tip of the nose. */
const MID = 0.5;
const BALL = 0.33;

function paint(w: number, h: number, base: string, draw: (c: CanvasRenderingContext2D, rnd: () => number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  c.fillStyle = base;
  c.fillRect(0, 0, w, h);
  let seed = 23;
  draw(c, () => ((seed = (seed * 16807) % 2147483647) / 2147483647));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const std = (roughness: number, metalness: number, map: THREE.Texture, bump = 0) =>
  new THREE.MeshStandardMaterial({ map, roughness, metalness, ...(bump ? { bumpMap: map, bumpScale: bump } : {}) });

/** Wound tape on the cone, moulded wedges on the nose. */
const ablator = () => paint(2048, 512, '#4b3428', (c, rnd) => {
  for (let y = 0; y < 512; y += 5) {
    c.fillStyle = `rgba(${rnd() < 0.5 ? '20,8,4' : '150,95,65'},${0.05 + rnd() * 0.13})`;
    c.fillRect(0, y, 2048, 2 + rnd() * 3);
  }
  for (let i = 0; i < 1500; i++) {
    c.fillStyle = `rgba(20,8,4,${rnd() * 0.12})`;
    c.fillRect(rnd() * 2048, rnd() * 512, 20 + rnd() * 90, 2);
  }
});
const nose = () => paint(1024, 256, '#4a2b1e', (c, rnd) => {
  for (let i = 0; i < 16; i++) {
    c.fillStyle = `rgba(${i % 2 ? '15,6,3' : '130,80,55'},0.16)`;
    c.fillRect(i * 64, 0, 64, 256);
    c.fillStyle = 'rgba(10,4,2,0.8)';
    c.fillRect(i * 64 - 2, 0, 4, 256);
  }
  for (let i = 0; i < 700; i++) {
    c.fillStyle = `rgba(10,4,2,${rnd() * 0.15})`;
    c.fillRect(rnd() * 1024, rnd() * 256, 3, 10 + rnd() * 40);
  }
});
/** Pale cast resin with seams and screws. */
const cover = () => paint(1024, 512, '#cbbd9f', (c, rnd) => {
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = `rgba(${rnd() < 0.5 ? '110,92,66' : '255,248,230'},${rnd() * 0.09})`;
    c.fillRect(rnd() * 1024, rnd() * 512, 4 + rnd() * 26, 3 + rnd() * 12);
  }
  c.fillStyle = 'rgba(70,56,38,0.65)';
  c.fillRect(0, 40, 1024, 3);
  for (let i = 0; i < 48; i++) {
    c.beginPath();
    c.arc((i + 0.5) * (1024 / 48), 22, 4, 0, 7);
    c.fill();
  }
});
/** Bare titanium: panels joined with rows of screws, stained by handling. */
const titanium = (seams: number) => paint(2048, 512, '#a59d92', (c, rnd) => {
  for (let i = 0; i < 1600; i++) {
    c.fillStyle = `rgba(${rnd() < 0.55 ? '70,60,50' : '235,228,215'},${rnd() * 0.07})`;
    c.fillRect(rnd() * 2048, rnd() * 512, 10 + rnd() * 160, 2 + rnd() * 26);
  }
  const dot = (x: number, y: number) => {
    c.fillStyle = 'rgba(35,30,26,0.9)';
    c.beginPath();
    c.arc(x, y, 3.2, 0, 7);
    c.fill();
  };
  for (let i = 0; i < seams; i++) {
    const x = ((i + 0.5) * 2048) / seams;
    c.fillStyle = 'rgba(30,26,22,0.85)';
    c.fillRect(x - 1.5, 0, 3, 512);
    for (let y = 26; y < 512; y += 44) { dot(x - 13, y); dot(x + 13, y); }
  }
  for (let x = 16; x < 2048; x += 42) { dot(x, 16); dot(x, 496); }
});

/** A group standing on the side of the ball, its +x pointing outward. */
function onSide(angle: number, y: number, r: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(Math.cos(angle) * r, y, -Math.sin(angle) * r);
  g.rotation.y = angle;
  return g;
}
/** Round flange with screws, facing +x. */
function flange(r: number, inside: THREE.Material, m: Mats): THREE.Group {
  const g = new THREE.Group();
  g.add(tube(r, r * 0.94, 0, 0.012, m.steel, 32), ring(r * 0.86, 0.013, m.steel, r * 0.12), disc(r * 0.8, 0.011, inside));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TURN;
    const screw = mesh(new THREE.CylinderGeometry(r * 0.06, r * 0.06, 0.004, 8), m.dark, 0.0145 + r * 0.11);
    screw.position.x = Math.cos(a) * r * 0.86;
    screw.position.z = Math.sin(a) * r * 0.86;
    g.add(screw);
  }
  g.rotation.z = -Math.PI / 2;
  return g;
}
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = mesh(new THREE.BoxGeometry(w, h, d), m, y);
  o.position.x = x;
  o.position.z = z;
  return o;
};

export interface Probe {
  root: THREE.Group;
  /** Heat shield with the structure behind it. */
  shell: THREE.Group;
  /** Back cover, thrown off before the parachute opens. */
  lid: THREE.Group;
  ball: THREE.Group;
  /** Everything behind the shield, which nobody sees while the cover is on. */
  hidden: THREE.Object3D[];
  canopy: THREE.Group;
  /** Chars the shield: 0 is new, 1 is after entry. */
  burn: (k: number) => void;
}

export function buildProbe(m: Mats): Probe {
  const root = new THREE.Group();
  const shell = new THREE.Group();
  const lid = new THREE.Group();
  const ball = new THREE.Group();
  const back = new THREE.Group();
  shell.add(back);

  // ---- heat shield
  const wound = std(0.85, 0, ablator(), 0.6);
  const cap = std(0.8, 0, nose(), 0.6);
  // Ball of 22 cm that runs into sides of 45 degrees.
  const R = 0.222;
  const tip: Array<[number, number]> = Array.from({ length: 13 }, (_, i) => {
    const a = (i / 12) * (Math.PI / 4);
    return [R * Math.sin(a), R * (1 - Math.cos(a))];
  });
  const [ex, ey] = tip[12];
  const edge = ey + 0.62 - ex;
  shell.add(
    lathe(tip, cap, 96), ring(ex, ey, m.dark, 0.0022),
    lathe([[ex, ey], [0.4, ey + 0.4 - ex], [0.62, edge]], wound, 96),
    lathe([[0.62, edge], [0.63, edge + 0.013], [0.63, edge + 0.03], [0.618, edge + 0.042]], m.dark, 96)
  );
  // Behind the shield: a metal cone, its rim, the payload ring, guide rails, heaters and cables.
  const inner = lathe([[0.17, 0.12], [0.4, 0.35], [0.585, edge]], m.steel, 72);
  (inner.material as THREE.Material) = m.shell.clone();
  (inner.material as THREE.MeshStandardMaterial).side = THREE.BackSide;
  const rim = mesh(new THREE.RingGeometry(0.575, 0.619, 72), m.steel, edge + 0.042);
  rim.rotation.x = -Math.PI / 2;
  back.add(inner, rim, tube(0.585, 0.576, edge - 0.002, edge + 0.042, inner.material as THREE.Material), disc(0.18, 0.13, m.dark), ring(0.3, 0.262, m.steel, 0.014));
  for (let i = 0; i < 3; i++) {
    const g = onSide((i / 3) * TURN + 0.5, edge, 0.5);
    g.add(box(0.03, 0.1, 0.05, m.steel, 0.01, 0.01), box(0.1, 0.02, 0.06, m.shell, 0.04, 0.03), box(0.012, 0.08, 0.09, m.dark, -0.012, 0.01));
    back.add(g);
  }
  for (let i = 0; i < 15; i++) {
    const g = onSide(i * 2.4, i % 2 ? 0.4 : 0.47, i % 2 ? 0.43 : 0.5);
    g.rotation.z = Math.PI / 4;
    g.add(box(0.03, 0.03, 0.045, m.dark), box(0.034, 0.014, 0.02, m.gold));
    back.add(g);
  }
  const loops = Array.from({ length: 41 }, (_, i) => {
    const a = (i / 40) * TURN;
    const y = 0.42 + 0.02 * Math.sin(a * 7);
    return v(Math.cos(a) * (y + 0.035), y, Math.sin(a) * (y + 0.035));
  });
  back.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loops, true), 160, 0.008, 6, true), m.foil));

  // ---- back cover: a shallow dome with the lids of the mortar and of the access hole
  const low = edge + 0.044;
  const rise = 0.86 - low;
  const dome = (0.612 ** 2 + rise ** 2) / (2 * rise);
  const top = (r: number) => 0.86 - dome + Math.sqrt(dome ** 2 - r ** 2);
  const resin = std(0.78, 0, cover());
  lid.add(lathe(Array.from({ length: 25 }, (_, i): [number, number] => { const r = 0.612 * (1 - i / 24); return [r, top(r)]; }), resin, 96));
  const under = lathe([[0.6, low], [0.4, top(0.4) - 0.015], [0, 0.845]], m.shell, 64);
  under.material = inner.material as THREE.Material;
  lid.add(under);
  for (const [r, a, size] of [[0.27, 0.9, 0.125], [0.27, 0.9 + Math.PI, 0.105]] as const) {
    const plate = new THREE.Group();
    plate.position.set(Math.cos(a) * r, top(r), -Math.sin(a) * r);
    plate.quaternion.setFromUnitVectors(v(0, 1, 0), plate.position.clone().sub(v(0, 0.86 - dome, 0)).normalize());
    plate.add(tube(size, size * 0.97, -0.02, 0.008, resin, 48), disc(size * 0.97, 0.008, resin), ring(size, 0, m.dark, 0.002));
    for (let i = 0; i < 16; i++) {
      const s = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.004, 8), m.steel, 0.01);
      s.position.x = Math.cos((i / 16) * TURN) * size * 0.86;
      s.position.z = Math.sin((i / 16) * TURN) * size * 0.86;
      plate.add(s);
    }
    lid.add(plate);
  }

  // ---- descent module
  const part = sections(ball);
  const at = (y: number) => y + MID;
  const skin = std(0.42, 0.72, titanium(6));
  const bowl = std(0.5, 0.75, titanium(1));
  bowl.color.set(0x9a9691);
  ball.add(lathe([[0, at(-0.33)], [0.09, at(-0.322)], [0.17, at(-0.29)], [0.23, at(-0.235)], [0.272, at(-0.17)], [0.293, at(-0.11)]], bowl, 96));
  // Inlet of the mass spectrometer, at the lowest point.
  ball.add(tube(0.03, 0.03, at(-0.345), at(-0.325), m.steel, 24), disc(0.03, at(-0.345), m.dark, false), box(0.05, 0.022, 0.05, m.steel, 0.075, at(-0.333)));
  part('bowl');
  ball.add(
    lathe([[0.293, at(-0.11)], [0.301, at(-0.105)], [0.303, at(-0.088)], [0.297, at(-0.08)]], m.steel, 96),
    lathe([[0.297, at(-0.08)], [0.318, at(-0.02)], [0.329, at(0.05)], [BALL, at(0.1)], [0.324, at(0.14)]], skin, 96)
  );
  part('skin');
  ball.add(
    lathe([[0.325, at(0.14)], [0.327, at(0.147)], [0.3, at(0.19)], [0.258, at(0.224)]], m.paint, 96),
    tube(0.258, 0.246, at(0.222), at(0.252), m.steel, 96), ring(0.247, at(0.252), m.steel, 0.005), disc(0.246, at(0.246), m.gold)
  );
  for (let i = 0; i < 32; i++) {
    const s = onSide((i / 32) * TURN, at(0.237), 0.253);
    s.add(mesh(new THREE.SphereGeometry(0.0045, 8, 6), m.dark));
    ball.add(s);
  }
  part('deck');
  const horn = new THREE.Group();
  horn.add(tube(0.088, 0.088, 0, 0.034, m.steel, 48), lathe([[0.088, 0.034], [0.08, 0.05], [0, 0.054]], m.paint, 48));
  horn.position.set(0.105, at(0.247), 0);
  ball.add(horn);
  part('antenna');
  const pack = lathe([[0.092, 0], [0.09, 0.02], [0.066, 0.055], [0, 0.06]], m.paint, 10);
  pack.position.set(-0.115, at(0.247), 0);
  ball.add(pack, ...[-1, 1].map((s) => { const b = box(0.19, 0.004, 0.012, m.gold, -0.115, at(0.309), s * 0.03); return b; }));
  part('pack');

  // Instruments behind their windows and lids, unevenly spaced as on the real one.
  const lens = m.glass;
  const add = (a: number, y: number, r: number, ...things: THREE.Object3D[]) => {
    const g = onSide(a, at(y), r);
    if (things.length) g.add(...things);
    ball.add(g);
    return g;
  };
  add(0.35, 0.02, 0.322, flange(0.062, lens, m));
  add(0.8, -0.005, 0.317, flange(0.034, m.gold, m));
  const window = add(1.35, 0.07, 0.327, flange(0.046, lens, m));
  window.scale.set(1, 1.35, 1);
  // Two sensors on one long frame.
  const pair = add(3.05, 0.045, 0.324);
  for (const y of [-0.045, 0.045]) {
    const eye = flange(0.04, m.gold, m);
    eye.position.y = y;
    pair.add(eye);
  }
  // Open bay of the net flux radiometer under its small roof.
  add(1.98, 0.03, 0.318, box(0.02, 0.1, 0.13, m.dark), box(0.05, 0.006, 0.14, m.shell, 0.025, 0.054), box(0.05, 0.1, 0.005, m.shell, 0.02, 0, 0.068), box(0.026, 0.05, 0.02, m.steel, 0.02, 0.02, -0.02));
  // Arm of the nephelometer: a laser on the ball looks at mirrors on the arm.
  add(4.5, 0.05, 0.322, box(0.17, 0.022, 0.035, m.steel, 0.085), box(0.018, 0.07, 0.07, m.steel, 0.17), box(0.004, 0.05, 0.05, lens, 0.16), box(0.03, 0.06, 0.06, m.dark, 0.005));
  // Temperature sensor out in the wind.
  const probeArm = add(5.4, -0.02, 0.314);
  probeArm.add(strut(v(0, 0, 0), v(0.06, -0.05, 0), 0.005, m.steel), strut(v(0, -0.05, 0.02), v(0.06, -0.05, 0), 0.004, m.steel), ring(0.014, -0.05, m.steel, 0.003));
  probeArm.children[probeArm.children.length - 1].position.x = 0.072;
  part('instruments');
  // Antenna that listens for lightning: a dark rod.
  const rod = add(0.6, 0.178, 0.318);
  rod.add(strut(v(0.02, 0, -0.1), v(0.02, 0, 0.1), 0.013, m.dark), box(0.03, 0.02, 0.02, m.steel, 0.005, 0, -0.06), box(0.03, 0.02, 0.02, m.steel, 0.005, 0, 0.06));
  part('lightning');
  for (let i = 0; i < 3; i++) {
    const a = 1.7 + (i / 3) * TURN;
    const vane = add(a, 0.1, BALL, box(0.05, 0.02, 0.03, m.steel, 0.02));
    const blade = box(0.055, 0.075, 0.004, m.shell, 0.066);
    blade.rotation.x = 0.35;
    vane.add(blade);
  }
  part('vanes');

  // ---- parachute: 2.5 m of white ribbons with gaps between them, on twelve lines to three points
  const canopy = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0xf1ede3, roughness: 0.92, side: THREE.DoubleSide });
  const shade = new THREE.MeshStandardMaterial({ color: 0xd9d3c4, roughness: 0.92, side: THREE.DoubleSide });
  const GORES = 24;
  const HEM = 5.7;
  const at2 = (k: number, a: number) => {
    // Gores bulge between the seams, more toward the hem.
    const puff = 1 + 0.05 * k * Math.abs(Math.sin((a * GORES) / 2));
    return v(Math.cos(a) * 1.18 * Math.sin((k * Math.PI) / 2) ** 0.92 * puff, HEM + 0.86 * Math.cos((k * Math.PI) / 2) ** 0.9, Math.sin(a) * 1.18 * Math.sin((k * Math.PI) / 2) ** 0.92 * puff);
  };
  const RIBBONS = 11;
  for (let i = 0; i < RIBBONS; i++) {
    const from = 0.1 + (0.9 * i) / RIBBONS;
    const to = from + (0.9 / RIBBONS) * (i === RIBBONS - 1 ? 1 : 0.86);
    const pos: number[] = [];
    const index: number[] = [];
    const N = GORES * 6;
    for (let j = 0; j <= N; j++) for (const k of [from, to]) pos.push(...at2(k, (j / N) * TURN).toArray());
    for (let j = 0; j < N; j++) index.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    canopy.add(new THREE.Mesh(g, i % 5 === 4 ? shade : cloth));
  }
  const knots = [0, 1, 2].map((i) => v(Math.cos((i / 3) * TURN) * 0.22, at(0.25), Math.sin((i / 3) * TURN) * 0.22));
  const joint = v(0, 1.35, 0);
  for (const k of knots) canopy.add(strut(k, joint, 0.006, m.paint));
  canopy.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 16), m.steel, 1.36));
  for (let i = 0; i < GORES; i++) {
    const a = (i / GORES) * TURN;
    canopy.add(strut(v(0, 1.39, 0), at2(1, a), 0.0035, m.paint));
    const seam = new THREE.CatmullRomCurve3([0.1, 0.3, 0.5, 0.7, 0.85, 1].map((k) => at2(k, a)));
    canopy.add(new THREE.Mesh(new THREE.TubeGeometry(seam, 14, 0.005, 5), shade));
  }

  root.add(shell, lid, ball, canopy);
  const fresh = [wound.color.clone(), cap.color.clone()];
  const char = new THREE.Color(0x3a3432);
  return {
    root, shell, lid, ball, canopy, hidden: [ball, back],
    burn: (k) => [wound, cap].forEach((mat, i) => mat.color.lerpColors(fresh[i], char, k)),
  };
}
