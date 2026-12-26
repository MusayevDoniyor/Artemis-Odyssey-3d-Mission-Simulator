import * as THREE from 'three';
import { WALL, disc, fuse, lathe, mesh, ring, sections, strut, tube, type Mats } from '../flight/craft';
import { getSharedGLTFLoader } from '../flight/loader';
import { loadFlag } from '../hangar/flags';
import { loadLivery } from '../hangar/livery';
import { label, letters } from '../hangar/paint';
import { addCapsule } from '../hangar/rocket';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A square picture that repeats without a seam. */
function tile(ground: string, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = ground;
  c.fillRect(0, 0, 256, 256);
  draw(c);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
/** Thin copper-coloured blankets with rows of cells: the eight big wings. */
const blanket = () => tile('#8a6236', (c) => {
  c.fillStyle = '#2b2a3c';
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) c.fillRect(x * 32 + 3, y * 32 + 3, 26, 26);
});
/** Shields against dust and small stones, bolted on in plates of slightly different grey. */
const plates = () => tile('#d9d7d0', (c) => {
  ['#cfcdc5', '#dedcd6', '#d3d2cc', '#e2e0da', '#d8d5cc', '#cccac3', '#dddbd3', '#d1cfc9'].forEach((grey, i) => {
    const [x, y] = [(i % 2) * 128, Math.floor(i / 2) * 64];
    c.fillStyle = grey;
    c.fillRect(x, y, 128, 64);
    c.strokeStyle = 'rgba(70,72,76,0.6)';
    c.lineWidth = 1.5;
    c.strokeRect(x, y, 128, 64);
    c.fillStyle = 'rgba(60,62,66,0.7)';
    for (const [dx, dy] of [[8, 8], [120, 8], [8, 56], [120, 56]]) c.fillRect(x + dx - 1.5, y + dy - 1.5, 3, 3);
  });
});
/** Open girders with boxes and cables inside. */
const girder = () => tile('#4c4d4f', (c) => {
  c.fillStyle = '#8f8d86';
  for (const [x, y, w, h] of [[30, 40, 70, 60], [150, 130, 80, 70], [40, 170, 60, 40]]) c.fillRect(x, y, w, h);
  c.strokeStyle = '#c9c7c0';
  c.lineWidth = 14;
  c.strokeRect(0, 0, 256, 256);
  c.lineWidth = 8;
  c.beginPath();
  for (const [x0, y0, x1, y1] of [[0, 0, 128, 256], [128, 256, 256, 0], [128, 0, 128, 256]]) { c.moveTo(x0, y0); c.lineTo(x1, y1); }
  c.stroke();
});
/** Lays a picture over a part from the side each corner faces, `size` metres to a square. */
function wrap(g: THREE.BufferGeometry, size: number) {
  const [p, n] = [g.attributes.position, g.attributes.normal];
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const at = x > y && x > z ? [p.getZ(i), p.getY(i)] : y > z ? [p.getZ(i), p.getX(i)] : [p.getX(i), p.getY(i)];
    uv.set([at[0] / size, at[1] / size], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
/** Metres to a square of each picture. */
const SQUARE: Record<string, number> = { hull: 3, truss: 3.4, wings: 2.3, cells: 4 };

/** The International Space Station, its front docking port at the origin and facing -x. */
export async function loadStation(m: Mats): Promise<THREE.Group> {
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...WALL });
  const skins: Record<string, THREE.Material> = {
    hull: new THREE.MeshStandardMaterial({ map: plates(), roughness: 0.55, metalness: 0.12, ...WALL }), trim: std(0xa9adb1, 0.5, 0.5), truss: new THREE.MeshStandardMaterial({ map: girder(), roughness: 0.6, metalness: 0.3, ...WALL }), ships: std(0x7d8272, 0.8),
    radiators: new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.4, side: THREE.DoubleSide }),
    cells: m.cells,
    wings: new THREE.MeshStandardMaterial({ map: blanket(), roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide }),
  };
  const root = (await getSharedGLTFLoader().loadAsync('/assets/artemis2/station.glb')).scene;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const name = (o.material as THREE.Material).name;
    o.material = skins[name];
    o.castShadow = o.receiveShadow = true;
    if (SQUARE[name]) wrap(o.geometry, SQUARE[name]);
  });
  // The ring a capsule catches, with the cross that its camera aims at.
  const port = new THREE.Group();
  port.add(tube(1.02, 0.86, -1.3, -0.35, m.white, 40), tube(0.8, 0.8, -0.6, 0, m.steel, 40), ring(0.8, 0, m.dark, 0.05), ring(0.98, -0.6, m.steel, 0.04), disc(0.8, -0.6, m.dark));
  for (const [w, d] of [[0.5, 0.05], [0.05, 0.5]]) port.add(mesh(new THREE.BoxGeometry(w, 0.02, d), m.paint, -0.57));
  port.add(ring(0.36, -0.58, m.paint, 0.02));
  fuse(port);
  port.rotation.z = Math.PI / 2;
  const station = new THREE.Group();
  station.add(root, port);
  return station;
}

/** The player's crew capsule with its nose open, standing on its trunk. */
export async function loadCapsule(m: Mats): Promise<THREE.Group> {
  const look = loadLivery('falcon');
  await Promise.all([letters(), loadFlag(look.flag)]);
  const paint = m.paint.clone();
  if (look.nose >= 0) paint.color.setHex(look.nose);
  const root = new THREE.Group();
  const r = 2;
  addCapsule(root, sections(root), { ...m, paint }, r, r, null);
  const skin = { on: root, r, y0: 0.45, y1: 3.95, color: paint.color.getHex() };
  label(look, { ...skin, y0: 2.2 }, [Math.PI * 1.56], { flag: true }, 1.3);
  // Turned over, so that the words read from the nose to the foot and stand upright for the camera behind.
  const over = new THREE.Group();
  label({ ...look, sideways: true }, { ...skin, on: over }, [Math.PI * -0.22], { text: look.text }, 0.5);
  over.rotation.x = Math.PI;
  over.position.y = skin.y0 + skin.y1;
  root.add(over);
  return root;
}

/** Window bay under the station: six slanted panes around a round one, seen from inside. */
export function buildCupola(): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: 0x5b5c5e, roughness: 0.75, metalness: 0.2 });
  const at = (i: number, r: number, y: number) => v(Math.cos((i / 6) * Math.PI * 2) * r, y, Math.sin((i / 6) * Math.PI * 2) * r);
  for (let i = 0; i < 6; i++) {
    g.add(strut(at(i, 1.25, 0.1), at(i, 0.5, -1.05), 0.035, frame), strut(at(i, 1.25, 0.1), at(i + 1, 1.25, 0.1), 0.05, frame), strut(at(i, 0.5, -1.05), at(i + 1, 0.5, -1.05), 0.035, frame));
  }
  const wall = lathe([[1.28, 0.1], [1.35, 0.5], [1.1, 1.3], [0, 1.5]], new THREE.MeshStandardMaterial({ color: 0x8d8c86, roughness: 0.8, side: THREE.DoubleSide }), 6);
  wall.rotation.y = Math.PI / 2;
  g.add(wall);
  return g;
}
