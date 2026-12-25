import * as THREE from 'three';
import { DEG } from '../sim/artemis2/constants';
import { WORLDS } from '../sim/world/worlds';
import { LOOKS } from './looks';
import type { LandingSite } from './site';
import { globeFrame, skyDirection } from './terrain';

const texture = (url: string) => {
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

/** Draws a thing of the sky behind everything else, whatever its order. */
function behind<T extends THREE.Material>(m: T): T {
  m.depthWrite = false;
  m.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace(/}\s*$/, '  gl_Position.z = gl_Position.w; }'); };
  return m;
}

export interface Sky {
  /** Follows the camera: stars, Sun, Earth, daylight. */
  near: THREE.Group;
  /** The rest of the world, beyond the relief tiles. */
  globe: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  /** Share of the full daylight sky, 0 in space to 1 at the ground. */
  daylight(share: number): void;
  dispose(): void;
}

export function buildSky(land: LandingSite, sunDir: THREE.Vector3): Sky {
  const { file } = land;
  const world = WORLDS[file.world ?? 'moon'];
  const look = LOOKS[world.id];
  const near = new THREE.Group();
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [];
  const col: number[] = [];
  for (let i = 0; i < 4200; i++) {
    const y = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    pos.push(r * Math.cos(a) * 1000, y * 1000, r * Math.sin(a) * 1000);
    const b = 0.05 + 0.55 * Math.pow(rnd(), 9);
    col.push(b, b * 0.96, b * (0.86 + 0.2 * rnd()));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const starry = behind(new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true }));
  const stars = new THREE.Points(g, starry);
  stars.renderOrder = -10;
  near.add(stars);

  let dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> | null = null;
  if (look.sky) {
    dome = new THREE.Mesh(
      new THREE.SphereGeometry(950, 48, 32),
      behind(new THREE.ShaderMaterial({
        uniforms: {
          uLow: { value: new THREE.Vector3(...look.sky.low) }, uHigh: { value: new THREE.Vector3(...look.sky.high) }, uGlow: { value: new THREE.Vector3(...look.sky.glow) },
          uSun: { value: sunDir }, uDay: { value: 1 },
        },
        vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 uLow, uHigh, uGlow, uSun; uniform float uDay; varying vec3 vD;
          void main() {
            vec3 d = normalize(vD); float s = max(0.0, dot(d, uSun));
            vec3 c = mix(uLow, uHigh, smoothstep(0.0, 0.75, max(0.0, d.y))) + uGlow * (0.35 * pow(s, 14.0) + 0.5 * pow(s, 160.0));
            // From space the air is a thin bright line above the horizon.
            gl_FragColor = vec4(c, uDay * mix(1.0, 0.9, d.y));
          }`,
        side: THREE.BackSide, transparent: true,
      }))
    );
    dome.renderOrder = -7;
    near.add(dome);
  }

  if (world.id !== 'venus') {
    const glare = document.createElement('canvas');
    glare.width = glare.height = 256;
    const c = glare.getContext('2d')!;
    const fade = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [at, a] of [[0, 1], [0.05, 1], [0.062, 0.05], [0.12, 0.018], [0.3, 0.004], [0.7, 0]]) fade.addColorStop(at, `rgba(255,248,236,${a})`);
    c.fillStyle = fade;
    c.fillRect(0, 0, 256, 256);
    const sun = new THREE.Sprite(behind(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glare), color: new THREE.Color(6, 5.8, 5.4), transparent: true, blending: THREE.AdditiveBlending })));
    sun.position.copy(sunDir).multiplyScalar(900);
    // The Sun's disc shrinks with distance: from Pluto it is only a very bright star.
    sun.scale.setScalar((900 * 2 * Math.tan((Math.max(0.04, 0.265 / world.sunAu)) * DEG)) / 0.1);
    sun.renderOrder = -6;
    near.add(sun);
  }

  if (file.earth) {
    // Earth at its true size in this sky, 1.9 degrees across, lit from the same Sun.
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(900 * Math.tan(0.95 * DEG), 48, 32),
      behind(new THREE.ShaderMaterial({
        uniforms: { uMap: { value: texture('/assets/planets/earth.jpg') }, uClouds: { value: texture('/assets/planets/earth-clouds.png') }, uSun: { value: sunDir } },
        vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform sampler2D uMap, uClouds; uniform vec3 uSun; varying vec2 vUv; varying vec3 vN;
          void main() {
            vec4 k = texture2D(uClouds, vUv);
            vec3 c = mix(texture2D(uMap, vUv).rgb, vec3(0.9), clamp(k.r * k.a * 1.1, 0.0, 1.0)) + vec3(0.02, 0.05, 0.12);
            gl_FragColor = vec4(c * smoothstep(-0.12, 0.45, dot(normalize(vN), uSun)) * 1.35, 1.0);
          }`,
      }))
    );
    earth.position.copy(skyDirection(file.earth)).multiplyScalar(900);
    // Seen from the Moon's south pole, Earth hangs upside down.
    earth.rotation.set(file.latitude < 0 ? Math.PI : 0, 0.7, 0.35);
    earth.renderOrder = -8;
    near.add(earth);
  }

  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(world.radius - 12_000, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texture(look.map) }, uSun: { value: sunDir }, uPowder: { value: look.powder }, uGrey: { value: world.id === 'moon' ? 1 : 0 },
        uAir: { value: new THREE.Vector3(...(look.sky?.low ?? [0, 0, 0])) },
      },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform sampler2D uMap; uniform vec3 uSun, uAir; uniform float uPowder, uGrey; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN); float mu0 = max(0.0, dot(n, uSun)); float mu = max(0.03, dot(n, normalize(vV)));
          vec3 t = texture2D(uMap, vUv).rgb;
          vec3 a = mix(t * 1.5, vec3(1.0, 0.965, 0.915) * (0.4 + 1.1 * t.g), uGrey);
          vec3 c = a * 1.15 * mix(mu0 * 0.85, mu0 / (mu0 + mu * 0.55 + 0.05), max(uPowder, 0.25));
          c += uAir * pow(1.0 - mu, 4.0) * smoothstep(-0.05, 0.4, dot(n, uSun)) * 0.9;
          gl_FragColor = vec4(c + vec3(0.004), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    })
  );
  globe.quaternion.setFromRotationMatrix(globeFrame(file).transpose());
  globe.position.y = -(world.radius + file.elevation);
  globe.renderOrder = -5;

  return {
    near, globe,
    daylight(share) {
      if (!dome) return;
      dome.material.uniforms.uDay.value = share;
      starry.opacity = 1 - share;
    },
    dispose() {
      for (const o of [...near.children, globe] as THREE.Mesh[]) {
        o.geometry.dispose();
        const m = o.material as THREE.Material & { map?: THREE.Texture; uniforms?: Record<string, THREE.IUniform> };
        m.map?.dispose();
        for (const u of Object.values(m.uniforms ?? {})) if (u.value instanceof THREE.Texture) u.value.dispose();
        m.dispose();
      }
    },
  };
}
