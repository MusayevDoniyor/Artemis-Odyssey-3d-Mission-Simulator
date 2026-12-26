// Turns NASA's grey model of the International Space Station into the one the docking mission uses.
//   node tools/station/bake.mjs
// Metres, forward docking port at the origin, x into the station, y away from Earth, parts grouped by material.
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { draco } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';

const SOURCE = 'assets-src/crafts/iss.glb';
const TARGET = 'public/assets/artemis2/station.glb';
/** One unit of the model is 100 inches: the truss comes out 109 m long. */
const METRES = 2.54;
/** Where the game puts the ring of the forward docking port: just in front of the port in the model. */
const PORT = [0.115, 16.3, 0];

const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const place = ([x, y, z]) => [-(y - PORT[1]) * METRES, -(x - PORT[0]) * METRES, -(z - PORT[2]) * METRES];
const turn = ([x, y, z]) => [-y, -x, -z];

/** What a triangle is made of, from its material in NASA's file. */
function role(name) {
  if (name.startsWith('lambert7')) return 'wings';
  if (name.startsWith('soyuz_blinn4')) return 'radiators';
  if (name.startsWith('lambert4')) return 'cells';
  if (name.startsWith('lambert3')) return 'truss';
  if (name.startsWith('bendedtruss_blin.') || name.startsWith('soyuz') || name.startsWith('lambert6')) return 'ships';
  if (name.startsWith('blinn1') || name.startsWith('anisotropic')) return 'hull';
  return 'trim';
}

const groups = {};
let dropped = 0;
for (const node of (await io.read(SOURCE)).getRoot().listNodes()) {
  // A pile of discs far above the station that belongs to no part of it.
  if (!node.getMesh() || /^(pCylinder|bendedtru)/.test(node.getName())) continue;
  const m = node.getWorldMatrix();
  const move = (v, w) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * w);
  for (const prim of node.getMesh().listPrimitives()) {
    const [pos, nor, idx] = [prim.getAttribute('POSITION'), prim.getAttribute('NORMAL'), prim.getIndices().getArray()];
    const g = (groups[role(prim.getMaterial().getName())] ??= { pos: [], nor: [], idx: [] });
    const map = new Map();
    for (let i = 0; i < idx.length; i += 3) {
      const three = [idx[i], idx[i + 1], idx[i + 2]];
      const [a, b, c] = three.map((k) => place(move(pos.getElement(k, []), 1)));
      const [u, v] = [b.map((q, k) => q - a[k]), c.map((q, k) => q - a[k])];
      if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) < 1e-6) { dropped++; continue; }
      [a, b, c].forEach((p, k) => {
        if (!map.has(three[k])) {
          map.set(three[k], g.pos.length / 3);
          const n = turn(move(nor.getElement(three[k], []), 0));
          const len = Math.hypot(...n) || 1;
          g.pos.push(...p);
          g.nor.push(...n.map((q) => q / len));
        }
        g.idx.push(map.get(three[k]));
      });
    }
  }
}

const out = new Document();
const buffer = out.createBuffer();
const scene = out.createScene();
const list = (type, array) => out.createAccessor().setType(type).setArray(array).setBuffer(buffer);
for (const [kind, g] of Object.entries(groups)) {
  const prim = out.createPrimitive().setMaterial(out.createMaterial(kind))
    .setAttribute('POSITION', list('VEC3', new Float32Array(g.pos))).setAttribute('NORMAL', list('VEC3', new Float32Array(g.nor))).setIndices(list('SCALAR', new Uint32Array(g.idx)));
  scene.addChild(out.createNode(kind).setMesh(out.createMesh(kind).addPrimitive(prim)));
  const [lo, hi] = [0, 1, 2].map((k) => g.pos.filter((_, i) => i % 3 === k)).reduce(([l, h], q) => [[...l, q.reduce((s, v) => Math.min(s, v), 1e9).toFixed(1)], [...h, q.reduce((s, v) => Math.max(s, v), -1e9).toFixed(1)]], [[], []]);
  console.log(kind.padEnd(10), g.idx.length / 3, 'triangles', lo.join(' '), '..', hi.join(' '));
}
out.createExtension(KHRDracoMeshCompression);
await out.transform(draco({ quantizePosition: 15 }));
await io.write(TARGET, out);
console.log(`${dropped} empty triangles left out`);
