import * as THREE from 'three';
import { WALL, bell, disc, lathe, makePlume, mesh, ring, sections, strut, tube, type Mats, type Plume } from '../flight/craft';
import { LANDER } from '../sim/lunar/lander';

export interface LanderModel {
  root: THREE.Group;
  plumes: Plume[];
  lamp: THREE.Mesh;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Two-crew lander at true size, metres, feet at y = 0. Built here after the published size and layout
 * of Blue Moon Mark 2 (16 m tall, 7 m wide, crew cabin low, hydrogen tank on top); NASA offers no model.
 */
export function buildLander(m: Mats): LanderModel {
  const root = new THREE.Group();
  const part = sections(root);
  const blanket = new THREE.MeshStandardMaterial({ color: 0xd9d6cd, roughness: 0.72, metalness: 0.05, ...WALL });
  const window = new THREE.MeshStandardMaterial({ color: 0x0a0d12, roughness: 0.12, metalness: 0.2, emissive: 0xffc27a, emissiveIntensity: 0.35 });

  // Engine bay with three engines.
  root.add(lathe([[2.5, 1.55], [3.1, 1.75], [3.1, 2.5], [2.9, 2.7]], m.foil, 48), disc(2.5, 1.55, m.gold, false), disc(2.9, 2.69, m.dark));
  const plumes: Plume[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const n = bell(0.55, 0.13, 1.05, m.nozzle);
    n.position.set(Math.cos(a) * 1.35, 0.72, Math.sin(a) * 1.35);
    const p = makePlume(0.5, 13, 0xcfe0ff, 0x5f7dff);
    p.mesh.position.set(Math.cos(a) * 1.35, 0.72, Math.sin(a) * 1.35);
    root.add(n, p.mesh);
    plumes.push(p);
  }

  part('engines');
  // Crew cabin: windows ahead (+x), hatch and ladder behind them on the +z side.
  root.add(tube(3.05, 3.05, 2.7, 6.3, blanket), lathe([[3.05, 6.3], [2.9, 6.7], [2.3, 6.95], [0, 6.79]], blanket), disc(3.05, 2.71, m.dark, false));
  for (const y of [2.7, 4.5, 6.3]) root.add(ring(3.06, y, m.steel, 0.045));
  for (const a of [-0.36, 0.36]) {
    const frame = mesh(new THREE.CylinderGeometry(3.09, 3.09, 1.15, 12, 1, true, Math.PI / 2 - a - 0.23, 0.46), m.dark, 5.3);
    const pane = mesh(new THREE.CylinderGeometry(3.12, 3.12, 0.95, 12, 1, true, Math.PI / 2 - a - 0.19, 0.38), window, 5.3);
    root.add(frame, pane);
  }
  root.add(mesh(new THREE.CylinderGeometry(3.1, 3.1, 1.9, 12, 1, true, -0.24, 0.48), m.steel, 3.95));
  root.add(mesh(new THREE.CylinderGeometry(3.13, 3.13, 1.66, 12, 1, true, -0.2, 0.4), m.paint, 3.95));
  part('cabin');
  const porch = mesh(new THREE.BoxGeometry(1.5, 0.08, 1), m.steel, 2.95);
  porch.position.z = 3.5;
  root.add(porch);
  for (const x of [-0.32, 0.32]) root.add(strut(v(x, 2.95, 3.95), v(x, 0.35, 4.45), 0.035, m.steel));
  for (let i = 0; i < 9; i++) {
    const k = i / 9;
    root.add(strut(v(-0.32, 2.85 - 2.4 * k, 3.97 + 0.46 * k), v(0.32, 2.85 - 2.4 * k, 3.97 + 0.46 * k), 0.022, m.steel));
  }

  part('ladder');
  // Open truss, oxygen tank inside, then the large hydrogen tank.
  root.add(lathe([[0, 6.8], [1.6, 6.95], [2.25, 7.7], [1.6, 8.5], [0, 8.7]], m.foil, 40));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const b = ((i + (i % 2 ? 1 : -1)) / 12) * Math.PI * 2;
    root.add(strut(v(Math.cos(a) * 2.7, 6.7, Math.sin(a) * 2.7), v(Math.cos(b) * 3.2, 8.75, Math.sin(b) * 3.2), 0.05, m.steel));
  }
  part('oxygen');
  root.add(ring(3.2, 8.75, m.steel, 0.08));
  root.add(lathe([[0, 8.72], [2.2, 8.5], [3.1, 8.9], [3.45, 9.6], [3.45, 13.1], [3.1, 13.9], [2.2, 14.5], [1.05, 14.75]], m.white, 72));
  for (const y of [9.6, 11.35, 13.1]) root.add(ring(3.46, y, m.steel, 0.035));
  part('hydrogen');
  // Radiators and solar panels around the tank.
  for (let i = 0; i < 4; i++) {
    const at = (i / 4) * Math.PI * 2 + 0.35;
    root.add(mesh(new THREE.CylinderGeometry(3.53, 3.53, 3, 14, 1, true, at, 0.86), i % 2 ? m.cells : m.paint, 11.35));
  }
  part('panels');
  // Docking port, antenna, thruster pods.
  root.add(tube(1.05, 0.85, 14.7, 15.25, m.steel, 40), tube(0.72, 0.72, 15.2, LANDER.height, m.dark, 40), disc(0.72, 15.5, m.dark), disc(0.86, 15.25, m.steel));
  root.add(ring(0.78, LANDER.height, m.steel, 0.06), ring(1.05, 14.75, m.steel, 0.06));
  part('port');
  root.add(strut(v(1.5, 14.4, 1.5), v(2.3, 15.4, 2.3), 0.05, m.steel));
  const dish = lathe([[0.02, 0], [0.35, 0.06], [0.62, 0.22]], new THREE.MeshStandardMaterial({ color: 0xe9e8e3, roughness: 0.5, side: THREE.DoubleSide }), 32);
  dish.position.copy(v(2.3, 15.4, 2.3));
  dish.rotation.z = -0.9;
  root.add(dish);
  part('dish');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pod = new THREE.Group();
    pod.add(mesh(new THREE.BoxGeometry(0.42, 0.6, 0.6), m.paint));
    for (const [y, z] of [[0.4, 0], [-0.4, 0], [0, 0.42], [0, -0.42]]) {
      const n = bell(0.12, 0.04, 0.2, m.nozzle);
      n.position.set(0.08, y, z);
      n.rotation.x = y > 0 ? Math.PI : z > 0 ? -Math.PI / 2 : z < 0 ? Math.PI / 2 : 0;
      pod.add(n);
    }
    pod.position.set(Math.cos(a) * 3.62, 8.95, Math.sin(a) * 3.62);
    pod.rotation.y = -a;
    root.add(pod);
  }

  part('jets');
  // Four legs.
  const reach = LANDER.legRadius;
  for (let i = 0; i < 4; i++) {
    const leg = new THREE.Group();
    leg.add(strut(v(3.0, 5.0, 0), v(reach - 0.05, 0.3, 0), 0.13, m.paint), strut(v(3.6, 3.9, 0), v(reach - 0.05, 0.3, 0), 0.085, m.steel));
    for (const s of [-1, 1]) leg.add(strut(v(2.85, 2.3, s * 1.05), v(4.45, 1.55, 0), 0.06, m.steel));
    leg.add(lathe([[0, 0], [0.55, 0.02], [0.7, 0.16], [0.4, 0.26], [0, 0.34]], m.gold, 28));
    leg.children[leg.children.length - 1].position.x = reach;
    leg.rotation.y = (i / 4) * Math.PI * 2 + Math.PI / 4;
    root.add(leg);
  }

  part('legs');
  const lamp = mesh(new THREE.SphereGeometry(0.1, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6.4, 7) }), 6.45);
  lamp.position.set(2.2, 6.45, 2.25);
  root.add(lamp);
  part('cabin');
  return { root, plumes, lamp };
}
