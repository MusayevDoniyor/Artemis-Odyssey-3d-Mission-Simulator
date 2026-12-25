import * as THREE from 'three';
import { clamp, DEG } from '../sim/artemis2/constants';
import { footing } from '../sim/lunar/ground';
import { WORLDS } from '../sim/world/worlds';
import { LOOKS } from './looks';
import type { LandingSite } from './site';

const QUADS = 32;
const MAX_NODES = 900;

/** Direction toward the Sun or Earth in the site's frame. */
export function skyDirection(d: { elevation: number; azimuth: number }): THREE.Vector3 {
  const e = d.elevation * DEG;
  const a = d.azimuth * DEG;
  return new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
}

/** The site's axes written in the globe's own frame: y north, x toward longitude 0, z toward 90 degrees west. */
export function globeFrame(file: LandingSite['file']): THREE.Matrix4 {
  const la = file.latitude * DEG;
  const lo = file.longitude * DEG;
  const up = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
  const north = new THREE.Vector3(-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo));
  const east = north.clone().cross(up);
  const b = (file.bearing ?? 180) * DEG;
  const ahead = north.multiplyScalar(Math.cos(b)).addScaledVector(east, Math.sin(b));
  return new THREE.Matrix4().makeBasis(ahead, up, ahead.clone().cross(up));
}

let grain: THREE.DataTexture | null = null;
/** Tileable fine relief for what the altimeter cannot see: small craters, clods and grain. */
function grainTexture(): THREE.DataTexture {
  const n = 512;
  const h = new Float32Array(n * n);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const stamp = (x: number, y: number, r: number, depth: number, bump: boolean) => {
    const e = Math.ceil(r * 1.7);
    for (let j = -e; j <= e; j++) {
      for (let i = -e; i <= e; i++) {
        const d = Math.hypot(i, j) / r;
        const v = bump ? Math.max(0, 1 - d * d) : d < 1 ? d * d - 1 + 0.3 : 0.3 * Math.exp(-(d - 1) * 5);
        h[((y + j + n) % n) * n + ((x + i + n) % n)] += v * depth;
      }
    }
  };
  for (let i = 0; i < 9000; i++) stamp(Math.floor(rnd() * n), Math.floor(rnd() * n), 1.5 + rnd() * 3, 0.3 * rnd(), true);
  for (let i = 0; i < 900; i++) {
    const r = 3 * Math.pow(rnd(), -0.55);
    stamp(Math.floor(rnd() * n), Math.floor(rnd() * n), Math.min(r, 34), 0.24 * Math.min(r, 34) * (0.3 + 0.7 * rnd()), false);
  }
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const k = y * n + x;
      out[k * 4] = clamp(128 + (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * 90, 0, 255);
      out[k * 4 + 1] = clamp(128 + (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * 90, 0, 255);
      out[k * 4 + 2] = clamp(128 + h[k] * 26, 0, 255);
      out[k * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Real relief drawn as a quadtree of patches, fine near the camera and coarse toward the horizon. */
export class Terrain {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private nodes = new Float32Array(MAX_NODES * 4);
  private attribute: THREE.InstancedBufferAttribute;
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere();
  private cam = new THREE.Vector3();
  private count = 0;
  private radius: number;
  private half: number[];
  private cell: number[];

  /** `picture` is the photograph of the whole world, which colours the distance. */
  constructor(private land: LandingSite, picture: THREE.Texture) {
    const { tiles, file } = land;
    const world = file.world ?? 'moon';
    const look = LOOKS[world];
    const n = file.size;
    this.radius = WORLDS[world].radius + file.elevation;
    this.cell = tiles.map((t) => t.cell);
    this.half = tiles.map((t) => (t.cell * n) / 2);
    const depth = tiles.length;
    const height = new Float32Array(n * n * depth);
    const shade = new Uint8Array(n * n * depth * 4);
    const sun = skyDirection(file.sun);
    tiles.forEach((t, layer) => {
      height.set(t.heights, layer * n * n);
      const h = t.heights;
      for (let r = 0; r < n; r++) {
        const r0 = Math.max(0, r - 1) * n;
        const r1 = Math.min(n - 1, r + 1) * n;
        const z = (r - n / 2) * t.cell;
        for (let c = 0; c < n; c++) {
          const k = r * n + c;
          const c1 = Math.min(n - 1, c + 1);
          const c0 = Math.max(0, c - 1);
          const gx = (h[r * n + c1] - h[r * n + c0]) / ((c1 - c0) * t.cell);
          const gz = (h[r1 + c] - h[r0 + c]) / ((r1 - r0) / n * t.cell);
          const l = 1 / Math.sqrt(1 + gx * gx + gz * gz);
          // The Sun as seen from this point of the curved Moon.
          const ax = ((c - n / 2) * t.cell) / this.radius;
          const az = z / this.radius;
          const sy = sun.y + sun.x * ax + sun.z * az;
          const mu = (-gx * (sun.x - sun.y * ax) - gz * (sun.z - sun.y * az) + sy) * l;
          const o = (layer * n * n + k) * 4;
          shade[o] = 127.5 - gx * l * 127.5;
          shade[o + 1] = 127.5 - gz * l * 127.5;
          shade[o + 2] = 255 * Math.sqrt(clamp(mu, 0, 1));
          shade[o + 3] = t.light[k];
        }
      }
    });
    const heights = new THREE.DataArrayTexture(height, n, n, depth);
    heights.format = THREE.RedFormat;
    heights.type = THREE.FloatType;
    heights.needsUpdate = true;
    const shades = new THREE.DataArrayTexture(shade, n, n, depth);
    shades.magFilter = THREE.LinearFilter;
    shades.minFilter = THREE.LinearMipmapLinearFilter;
    shades.generateMipmaps = true;
    shades.anisotropy = 8;
    shades.needsUpdate = true;

    const geo = new THREE.InstancedBufferGeometry();
    const pos: number[] = [];
    const idx: number[] = [];
    // One extra ring of points hangs down as a skirt and hides gaps between patches of different size.
    const w = QUADS + 3;
    for (let r = 0; r < w; r++) {
      for (let c = 0; c < w; c++) {
        const rim = r === 0 || c === 0 || r === w - 1 || c === w - 1;
        pos.push(clamp(c - 1, 0, QUADS), rim ? 1 : 0, clamp(r - 1, 0, QUADS));
        if (r < w - 1 && c < w - 1) {
          const k = r * w + c;
          idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
        }
      }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    this.attribute = new THREE.InstancedBufferAttribute(this.nodes, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    geo.setAttribute('node', this.attribute);

    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        uHeight: { value: heights }, uShade: { value: shades }, uGrain: { value: (grain ??= grainTexture()) },
        uCell: { value: this.cell }, uR: { value: this.radius }, uSun: { value: sun },
        uRing: { value: new THREE.Vector4(0, 0, 5, 0) }, uSteep: { value: 0 },
        uCasterA: { value: new THREE.Vector4(0, -1e7, 0, 0) }, uCasterB: { value: new THREE.Vector3(0, -1e7, 1) },
        uCrewA: { value: new THREE.Vector4(0, -1e7, 0, 0) }, uCrewB: { value: new THREE.Vector3(0, -1e7, 1) },
        uMeA: { value: new THREE.Vector4(0, -1e7, 0, 0) }, uMeB: { value: new THREE.Vector3(0, -1e7, 1) },
        uParkA: { value: new THREE.Vector4(0, -1e7, 0, 0) }, uParkB: { value: new THREE.Vector3(0, -1e7, 1) },
        uBeam: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uAim: { value: [0, 1, 2].map(() => new THREE.Vector3(1, 0, 0)) },
        uSoil: { value: new THREE.Vector3(...look.soil) }, uMap: { value: picture }, uGlobe: { value: new THREE.Matrix3().setFromMatrix4(globeFrame(file)) }, uFar: { value: file.world ? 1 : 0 }, uGrey: { value: world === 'moon' ? 1 : 0 }, uPowder: { value: look.powder }, uFill: { value: look.fill }, uDirect: { value: look.direct },
        uSky: { value: new THREE.Vector3(...(look.sky?.low ?? [0, 0, 0])) }, uHaze: { value: look.haze }, uDaylight: { value: 1 },
        uRim: { value: this.half[depth - 1] },
        uBlast: { value: 0 }, uLamp: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
      vertexShader: `
        precision highp sampler2DArray;
        in vec4 node;
        uniform sampler2DArray uHeight; uniform float uCell[${depth}]; uniform float uR;
        out vec3 vRel; out vec2 vMap; out vec3 vUp; flat out int vTier; out vec3 vPos;
        void main() {
          int tier = int(node.w + 0.5);
          vec2 m = node.xy + position.xz * node.z / ${QUADS}.0;
          float cell = uCell[tier];
          ivec2 t = clamp(ivec2(floor(m / cell + 0.5)) + ${n / 2}, ivec2(0), ivec2(${n - 1}));
          float h = texelFetch(uHeight, ivec3(t, tier), 0).r - position.y * min(node.z * 0.05, 2500.0);
          float d = max(length(m), 0.001);
          float a = d / uR;
          float s = sin(a);
          float k = sin(a * 0.5);
          vec3 p = vec3(m.x / d * s * (uR + h), h * cos(a) - 2.0 * uR * k * k, m.y / d * s * (uR + h));
          vUp = vec3(m.x / d * s, cos(a), m.y / d * s);
          vRel = p - cameraPosition; vMap = m; vTier = tier; vPos = p;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vRel, 1.0);
        }`,
      fragmentShader: `
        precision highp float; precision highp sampler2DArray;
        uniform sampler2DArray uShade; uniform sampler2D uGrain; uniform float uCell[${depth}];
        uniform vec3 uSun; uniform vec4 uRing; uniform float uSteep, uBlast;
        uniform vec3 uSoil, uSky; uniform sampler2D uMap; uniform mat3 uGlobe; uniform float uFar, uGrey; uniform float uPowder, uFill, uDirect, uHaze, uRim, uDaylight; uniform vec4 uCasterA, uCrewA, uMeA, uParkA, uLamp; uniform vec3 uCasterB, uCrewB, uMeB, uParkB;
        uniform vec4 uBeam[3]; uniform vec3 uAim[3];
        in vec3 vRel; in vec2 vMap; in vec3 vUp; in vec3 vPos; flat in int vTier;
        out vec4 outColor;
        // Shadow of an upright capsule: distance between the ray to the Sun and the capsule's axis.
        float capsule(vec4 a, vec3 b) {
          vec3 ba = b - a.xyz, pa = vPos - a.xyz;
          float bb = dot(ba, ba), bs = dot(ba, uSun), bp = dot(ba, pa), sp = dot(uSun, pa);
          float den = max(bb - bs * bs, 1e-4);
          float u = clamp((bp - bs * sp) / den, 0.0, 1.0);
          float t = u * bs - sp;
          if (t < 0.0) return 1.0;
          float gap = length(pa + uSun * t - ba * u) - a.w;
          return smoothstep(0.0, 0.02 + t * 0.0093, gap);
        }
        void main() {
          float dist = length(vRel);
          vec3 view = -vRel / dist;
          vec4 s = texture(uShade, vec3(vMap / (uCell[vTier] * ${n}.0) + 0.5 + 0.5 / ${n}.0, float(vTier)));
          vec2 g = s.xy * 2.0 - 1.0;
          // The relief fades out toward the edge of the map, where the plain globe takes over.
          float rim = smoothstep(0.84 * uRim, 0.985 * uRim, max(abs(vMap.x), abs(vMap.y)));
          g *= 1.0 - rim;
          float mu0 = mix(s.z * s.z, max(0.0, dot(vUp, uSun)), rim);
          vec3 fine = texture(uGrain, vMap / 5.0).xyz * 2.0 - 1.0;
          vec3 mid = texture(uGrain, vMap.yx / 41.0).xyz * 2.0 - 1.0;
          vec3 wide = texture(uGrain, vMap / 610.0).xyz * 2.0 - 1.0;
          vec2 bump = fine.xy * 0.34 * smoothstep(90.0, 12.0, dist) + mid.yx * 0.17 * smoothstep(1800.0, 200.0, dist) + wide.xy * 0.05 * smoothstep(30000.0, 4000.0, dist);
          bump *= 1.0 - 0.75 * uBlast * smoothstep(26.0, 6.0, length(vMap - uCasterA.xz));
          float lit = mix(s.w, 1.0, rim);
          float tilt = max(0.0, 1.0 - dot(g, g));
          mu0 = max(0.0, mu0 - dot(bump, uSun.xz)) * smoothstep(0.05, 0.75, lit);
          mu0 *= capsule(uCasterA, uCasterB) * capsule(uCrewA, uCrewB) * capsule(uMeA, uMeB) * capsule(uParkA, uParkB) * uDirect;
          vec3 e = normalize(vec3(1.0, 0.0, 0.0) - vUp * vUp.x);
          vec3 n = normalize(vUp * sqrt(tilt) + e * (g.x - bump.x) + cross(e, vUp) * (g.y - bump.y));
          float mu = max(0.03, dot(n, view));
          // Lommel-Seeliger reflection with a backscatter surge, as measured for lunar soil.
          float phase = dot(view, uSun);
          float glow = 1.0 + uPowder * (0.7 * pow(max(phase, 0.0), 12.0) + 0.25 * phase);
          float albedo = 0.94 + 0.13 * mid.z + 0.1 * fine.z + 0.12 * wide.z;
          vec3 soil = uSoil;
          float far = uFar * smoothstep(15000.0, 120000.0, dist);
          if (far > 0.0) {
            // Far away the ground takes the colours photographed from space, the same as the globe behind it.
            vec3 w = uGlobe * vUp;
            vec3 t = textureLod(uMap, vec2(atan(-w.z, w.x) / 6.2831853 + 0.5, asin(clamp(w.y, -1.0, 1.0)) / 3.1415927 + 0.5), 0.0).rgb;
            soil = mix(soil, mix(t * 1.5, vec3(1.0, 0.965, 0.915) * (0.4 + 1.1 * t.g), uGrey), far);
          }
          // Dry powder reflects like the Moon; air and coarser ground move it toward an even matte surface.
          vec3 col = soil * albedo * glow * 1.15 * mix(mu0 * 0.85, mu0 / (mu0 + mu * 0.55 + 0.05), max(uPowder, 0.25));
          // Light scattered back from sunlit slopes and from Earth keeps shadows from going fully black.
          col += (uHaze > 0.0 ? soil * uFill : vec3(1.0, 1.15, 1.5) * uFill) * albedo * (0.6 + 0.4 * n.y);
          if (uLamp.w > 0.0) {
            vec3 l = uLamp.xyz - vPos;
            float q = length(l);
            col += vec3(0.9, 0.95, 1.0) * albedo * uLamp.w * max(0.0, dot(n, l / q)) / (1.0 + q * q * 0.02);
          }
          // Headlights: xyz is the lamp, w its strength.
          for (int i = 0; i < 3; i++) {
            if (uBeam[i].w <= 0.0) continue;
            vec3 l = vPos - uBeam[i].xyz;
            float q = length(l);
            l /= q;
            float m0 = max(0.0, dot(n, -l));
            float cone = smoothstep(0.78, 0.97, dot(l, uAim[i]));
            col += soil * vec3(1.0, 0.98, 0.93) * albedo * uBeam[i].w * cone * m0 / (m0 + mu * 0.4 + 0.03) / (1.0 + q * q / 500.0);
          }
          if (uRing.w > 0.0) {
            float r = length(vMap - uRing.xy);
            float px = max(fwidth(r), 0.02);
            vec3 mark = mix(vec3(1.0), vec3(1.0, 0.2, 0.012), uSteep);
            float circle = 1.0 - smoothstep(px, px * 2.2, abs(r - uRing.z) - 0.22);
            float cross_ = (1.0 - smoothstep(px, px * 2.0, min(abs(vMap.x - uRing.x), abs(vMap.y - uRing.y)) - 0.05)) * step(uRing.z, r) * step(r, uRing.z * 1.7);
            float steep = smoothstep(0.165, 0.2, length(g)) * smoothstep(240.0, 120.0, r) * step(uRing.z, r);
            float hatch = smoothstep(0.35, 0.5, abs(fract((vMap.x + vMap.y) / 7.0) - 0.5) * 2.0);
            col = mix(col, vec3(0.55, 0.05, 0.02), steep * hatch * 0.6 * uRing.w);
            col = mix(col, mark, max(circle, cross_) * uRing.w);
          }
          if (uHaze > 0.0) {
            // Thinner air higher up: average the haze between the camera and the ground.
            float up = max(0.0, vRel.y < 0.0 ? -vRel.y : 0.0) / 11000.0;
            // From space the haze is still lit by the Sun; toward the edge of the map the globe takes over without it.
            float air = 1.0 - exp(-dist / uHaze * (up > 0.01 ? (1.0 - exp(-up)) / up : 1.0));
            col = mix(col, uSky * mix(0.45, 1.0, uDaylight), air * mix(0.35 * (1.0 - rim), 1.0, uDaylight));
          }
          outColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
  }

  slope(x: number, z: number, radius: number): number {
    return footing(this.land.site.ground, x, z, radius).slope;
  }
  /** Frees the memory this ground holds on the graphics card. */
  dispose(): void {
    this.uniforms.uHeight.value.dispose();
    this.uniforms.uShade.value.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
  get uniforms() {
    return this.mesh.material.uniforms;
  }

  /** Chooses the patches to draw for a camera. */
  update(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.cam.copy(camera.position);
    this.count = 0;
    const s = this.half[this.half.length - 1];
    this.visit(-s, -s, 2 * s);
    this.attribute.needsUpdate = true;
    this.mesh.geometry.instanceCount = this.count;
  }

  private visit(x: number, z: number, size: number): void {
    const reach = Math.max(Math.abs(x), Math.abs(z), Math.abs(x + size), Math.abs(z + size));
    const tier = this.half.findIndex((h) => reach <= h);
    const cx = x + size / 2;
    const cz = z + size / 2;
    const d = Math.max(1e-3, Math.hypot(cx, cz));
    const a = d / this.radius;
    const h = this.land.site.ground.height(cx, cz);
    const c = this.sphere.center.set((cx / d) * Math.sin(a) * (this.radius + h), Math.cos(a) * (this.radius + h) - this.radius, (cz / d) * Math.sin(a) * (this.radius + h));
    this.sphere.radius = size * 0.8 + Math.min(size * 0.4, 12_000);
    if (!this.frustum.intersectsSphere(this.sphere)) return;
    const near = Math.max(1, c.distanceTo(this.cam) - size * 0.6);
    if (size > near * 0.55 && size / QUADS > this.floor(x, z, size)) {
      const q = size / 2;
      this.visit(x, z, q);
      this.visit(x + q, z, q);
      this.visit(x, z + q, q);
      this.visit(x + q, z + q, q);
      return;
    }
    if (this.count >= MAX_NODES) return;
    this.nodes.set([x, z, size, tier], this.count * 4);
    this.count++;
  }
  /** Finest data cell found anywhere inside the patch. */
  private floor(x: number, z: number, size: number): number {
    const nx = clamp(0, x, x + size);
    const nz = clamp(0, z, z + size);
    const inner = Math.max(Math.abs(nx), Math.abs(nz));
    const t = this.half.findIndex((h) => inner < h);
    return this.cell[t < 0 ? this.cell.length - 1 : t] * 1.001;
  }
}
