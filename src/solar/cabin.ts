import * as THREE from 'three';

const V = THREE.Vector3;
/** Lines of text on one screen of the dashboard: a small title, a large value and a small line under it. */
export type Screen = [title: string, value: string, note: string];

/**
 * The cabin around the player's eyes, in metres: three windows over a dashboard, looking along -z.
 * It is drawn on top of the map with its own camera, because the map is measured in millions of kilometres.
 */
export class CabinView {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(60, 1, 0.02, 20);
  /** Everything that can stand between the eye and space. */
  private walls: THREE.Mesh[] = [];
  private sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
  private screens: Array<{ paper: CanvasRenderingContext2D; map: THREE.CanvasTexture; shown: string }> = [];
  private ray = new THREE.Raycaster();
  private trash: Array<{ dispose(): void }> = [];

  constructor() {
    const mat = (color: number, roughness = 0.8, metalness = 0.1) => this.keep(new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide }));
    const [shell, trim, dark, steel, signal] = [mat(0x6f757b), mat(0x2a2d31, 0.6), mat(0x121416, 0.5), mat(0xa9afb5, 0.35, 0.8), mat(0xf26b21, 0.6)];
    this.scene.add(new THREE.HemisphereLight(0xaebfd6, 0x2a2623, 0.55), this.sun);

    // Front: a wide window ahead and one on each side, turned toward the eye.
    const front = this.pane(1.5, 1.3, [1.28, 0.68, 0.12], 0.1, shell, trim, steel);
    front.position.set(0, 0.16, -1.15);
    this.scene.add(front);
    for (const side of [-1, 1]) {
      const wing = this.pane(1.05, 1.3, [0.8, 0.66, 0.16], 0.1, shell, trim, steel);
      wing.position.set(side * (0.75 + 0.525 * Math.cos(0.95)), 0.16, -1.15 + 0.525 * Math.sin(0.95));
      wing.rotation.y = -side * 0.95;
      this.scene.add(wing);
      // Lockers beside the seat.
      const locker = this.box(0.12, 2.3, 2.1, shell, [side * 1.42, -0.1, 0.72]);
      for (const y of [-0.55, 0, 0.55]) locker.add(this.bare(new THREE.BoxGeometry(0.02, 0.48, 0.9), trim, [-side * 0.065, y, -0.35]), this.bare(new THREE.BoxGeometry(0.03, 0.03, 0.22), signal, [-side * 0.085, y - 0.16, -0.35]));
      // Handrail along the window post.
      const rail = this.bare(new THREE.CapsuleGeometry(0.014, 0.62, 6, 12), steel, [side * 0.79, 0.16, -1.03]);
      this.scene.add(rail);
    }
    // Ceiling with rows of switches, leaning toward the eye.
    const top = this.box(2.9, 0.08, 1.0, shell, [0, 0.98, -0.75], 0.42);
    const knob = this.keep(new THREE.CapsuleGeometry(0.009, 0.022, 4, 8));
    const knobs = new THREE.InstancedMesh(knob, steel, 72);
    const place = new THREE.Matrix4();
    for (let i = 0; i < 72; i++) knobs.setMatrixAt(i, place.makeTranslation(-0.87 + (i % 24) * 0.07 + Math.floor((i % 24) / 6) * 0.045, -0.055, -0.28 + Math.floor(i / 24) * 0.13));
    top.add(this.bare(new THREE.BoxGeometry(2.05, 0.02, 0.48), dark, [0.0, -0.04, -0.15]), knobs);
    this.trash.push(knobs);
    this.box(2.9, 0.08, 2, shell, [0, 1.12, 0.7]);
    this.box(2.9, 0.08, 3.2, trim, [0, -1.25, 0.2]);
    this.box(2.9, 2.5, 0.1, shell, [0, -0.1, 1.75]);
    const hatch = this.bare(new THREE.TorusGeometry(0.5, 0.045, 10, 48), steel, [0, 0, 1.68]);
    this.scene.add(hatch);

    // Dashboard: three screens, buttons under them and two hand controllers.
    const dash = this.box(1.95, 0.5, 0.1, trim, [0, -0.4, -0.98], -0.62);
    // Narrow enough to stand between the panels of the page.
    dash.scale.setScalar(0.7);
    dash.add(this.bare(new THREE.BoxGeometry(1.95, 0.02, 0.012), signal, [0, 0.24, 0.05]));
    const key = this.keep(new THREE.BoxGeometry(0.045, 0.028, 0.02));
    const keys = new THREE.InstancedMesh(key, steel, 27);
    for (let i = 0; i < 27; i++) keys.setMatrixAt(i, place.makeTranslation(-0.79 + (i % 9) * 0.0565 + Math.floor(i / 9) * 0.565, -0.2, 0.055));
    dash.add(keys);
    this.trash.push(keys);
    for (const x of [-0.565, 0, 0.565]) {
      const page = document.createElement('canvas');
      page.width = 512;
      page.height = 330;
      const map = this.keep(new THREE.CanvasTexture(page));
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      dash.add(this.bare(new THREE.BoxGeometry(0.54, 0.35, 0.03), dark, [x, 0.035, 0.05]), this.bare(new THREE.PlaneGeometry(0.505, 0.325), this.keep(new THREE.MeshBasicMaterial({ map, toneMapped: false })), [x, 0.035, 0.067]));
      this.screens.push({ paper: page.getContext('2d')!, map, shown: '' });
    }
    this.box(2.9, 0.75, 0.08, shell, [0, -0.95, -0.85]);
    for (const side of [-1, 1]) {
      const stick = this.bare(new THREE.CapsuleGeometry(0.028, 0.13, 8, 16), dark, [side * 0.62, -0.72, -0.5]);
      stick.rotation.x = -0.25;
      this.scene.add(stick, this.bare(new THREE.CylinderGeometry(0.05, 0.07, 0.07, 20), trim, [side * 0.62, -0.83, -0.48]));
      this.box(0.22, 0.05, 0.6, trim, [side * 0.62, -0.88, -0.32]);
    }
    const lamp = new THREE.PointLight(0xbcd4ff, 0.5, 3, 1.6);
    lamp.position.set(0, -0.3, -0.6);
    this.scene.add(lamp);
  }
  private keep<T extends { dispose(): void }>(thing: T): T {
    this.trash.push(thing);
    return thing;
  }
  private bare(geometry: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number]): THREE.Mesh {
    const m = new THREE.Mesh(this.keep(geometry), material);
    m.position.set(...at);
    return m;
  }
  private box(w: number, h: number, d: number, material: THREE.Material, at: [number, number, number], lean = 0): THREE.Mesh {
    const m = this.bare(new THREE.BoxGeometry(w, h, d), material, at);
    m.rotation.x = lean;
    this.scene.add(m);
    this.walls.push(m);
    return m;
  }
  /** A wall with a rounded window, a dark seal around the glass and a ring of bolts. */
  private pane(w: number, h: number, [ww, wh, round]: [number, number, number], thick: number, shell: THREE.Material, seal: THREE.Material, steel: THREE.Material): THREE.Group {
    const outline = <T extends THREE.Path>(p: T, a: number, b: number, r: number): T => {
      p.moveTo(-a + r, -b);
      p.lineTo(a - r, -b);
      p.absarc(a - r, -b + r, r, -Math.PI / 2, 0, false);
      p.lineTo(a, b - r);
      p.absarc(a - r, b - r, r, 0, Math.PI / 2, false);
      p.lineTo(-a + r, b);
      p.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI, false);
      p.lineTo(-a, -b + r);
      p.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5, false);
      return p;
    };
    const plate = (a: number, b: number, r: number, hole: number) => {
      const s = outline(new THREE.Shape(), a, b, r);
      s.holes.push(outline(new THREE.Path(), ww / 2 - hole, wh / 2 - hole, round - hole));
      return s;
    };
    const root = new THREE.Group();
    const wall = this.bare(new THREE.ExtrudeGeometry(plate(w / 2, h / 2, 0.001, 0), { depth: thick, bevelEnabled: false, curveSegments: 10 }), shell, [0, 0, -thick]);
    const rim = this.bare(new THREE.ExtrudeGeometry(plate(ww / 2 + 0.05, wh / 2 + 0.05, round + 0.05, 0.018), { depth: 0.02, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 10 }), seal, [0, 0, 0]);
    const spots = outline(new THREE.Path(), ww / 2 + 0.024, wh / 2 + 0.024, round + 0.024).getSpacedPoints(36);
    const bolts = new THREE.InstancedMesh(this.keep(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 6).rotateX(Math.PI / 2)), steel, 36);
    const place = new THREE.Matrix4();
    for (let i = 0; i < 36; i++) bolts.setMatrixAt(i, place.makeTranslation(spots[i].x, spots[i].y, 0.03));
    this.trash.push(bolts);
    root.add(wall, rim, bolts);
    this.walls.push(wall, rim);
    return root;
  }
  /** True when the eye sees space that way; the direction is measured in the cabin. */
  open(way: THREE.Vector3): boolean {
    this.ray.set(new V(), way);
    return this.ray.intersectObjects(this.walls, false).length === 0;
  }
  /** Sunlight falls in from where the Sun is. */
  light(way: THREE.Vector3) {
    this.sun.position.copy(way).multiplyScalar(5);
  }
  show(screens: Screen[]) {
    screens.forEach(([title, value, note], i) => {
      const s = this.screens[i];
      const text = `${title}|${value}|${note}`;
      if (s.shown === text) return;
      s.shown = text;
      const c = s.paper;
      c.fillStyle = '#04070a';
      c.fillRect(0, 0, 512, 330);
      c.strokeStyle = '#3a4048';
      c.lineWidth = 3;
      c.strokeRect(14, 14, 484, 302);
      const line = (words: string, y: number, size: number, color: string, face: string) => {
        c.fillStyle = color;
        // Long names shrink instead of running off the glass.
        for (let px = size; ; px -= 2) {
          c.font = `${face} ${px}px 'Plus Jakarta Sans', sans-serif`;
          if (px < 20 || c.measureText(words).width < 440) break;
        }
        c.fillText(words, 36, y);
      };
      line(title, 76, 34, '#f26b21', '600');
      line(value, 172, 66, '#ffffff', '700');
      line(note, 262, 32, '#aab4bf', '500');
      s.map.needsUpdate = true;
    });
  }
  dispose() {
    for (const t of this.trash) t.dispose();
  }
}
