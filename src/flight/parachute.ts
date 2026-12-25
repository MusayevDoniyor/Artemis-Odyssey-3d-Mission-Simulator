import * as THREE from 'three';

export interface Cloth {
  /** Radius at the hem and height from hem to crown, m. */
  radius: number;
  rise: number;
  /** Height of the hem above the knot where the lines meet at `knot`. */
  hem: number;
  knot: number;
  gores: number;
  /** Rings of cloth from the vent at 0 to the hem at 1; beyond 1 they hang straight down. */
  rings: Array<[number, number]>;
  colour: (gore: number, ring: number) => THREE.ColorRepresentation;
}

/**
 * An open parachute: gores that bulge between their seams, rings with real gaps, an open vent at the top
 * and one line from every seam. The knot lies on the y axis.
 */
export function buildCanopy({ radius, rise, hem, knot, gores, rings, colour }: Cloth): THREE.Group {
  const TURN = Math.PI * 2;
  const at = (k: number, a: number): [number, number, number] => {
    const inside = Math.min(1, k);
    const puff = 1 + 0.045 * inside * Math.abs(Math.sin((a * gores) / 2));
    const r = radius * Math.sin((inside * Math.PI) / 2) ** 0.92 * puff;
    const y = hem + rise * Math.cos((inside * Math.PI) / 2) ** 0.9 - Math.max(0, k - 1) * rise;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const ACROSS = gores > 40 ? 2 : 4;
  rings.forEach(([from, to], ring) => {
    const down = Math.max(1, Math.round((to - from) * 14));
    for (let g = 0; g < gores; g++) {
      const c = new THREE.Color(colour(g, ring));
      const base = pos.length / 3;
      for (let i = 0; i <= ACROSS; i++) {
        for (let j = 0; j <= down; j++) {
          pos.push(...at(from + ((to - from) * j) / down, ((g + i / ACROSS) / gores) * TURN));
          col.push(c.r, c.g, c.b);
        }
      }
      for (let i = 0; i < ACROSS; i++) {
        for (let j = 0; j < down; j++) {
          const a = base + i * (down + 1) + j;
          index.push(a, a + 1, a + down + 1, a + 1, a + down + 2, a + down + 1);
        }
      }
    }
  });
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cloth.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  cloth.setIndex(index);
  cloth.computeVertexNormals();
  const group = new THREE.Group();
  // Thin cloth lets some light through, so its inner side is never black.
  group.add(new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, emissive: 0x221c16 })));

  const lines: number[] = [];
  const last = rings[rings.length - 1][1];
  for (let g = 0; g < gores; g++) {
    const a = (g / gores) * TURN;
    lines.push(0, knot, 0, ...at(last, a));
    // Tapes along the seams hold the rings together across the gaps.
    const STEPS = 10;
    for (let i = 0; i < STEPS; i++) lines.push(...at(rings[0][0] + ((last - rings[0][0]) * i) / STEPS, a), ...at(rings[0][0] + ((last - rings[0][0]) * (i + 1)) / STEPS, a));
  }
  const cords = new THREE.BufferGeometry();
  cords.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  group.add(new THREE.LineSegments(cords, new THREE.LineBasicMaterial({ color: 0xd8d2c6, transparent: true, opacity: gores > 40 ? 0.28 : 0.6 })));
  return group;
}
/** `n` rings of equal width between two places, with a gap after each. */
export const ringsOf = (n: number, from: number, to: number, gap: number): Array<[number, number]> =>
  Array.from({ length: n }, (_, i) => {
    const w = (to - from) / n;
    return [from + i * w, from + (i + 1) * w - (i < n - 1 ? w * gap : 0)];
  });
