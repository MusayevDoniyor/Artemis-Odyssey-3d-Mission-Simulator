import * as THREE from 'three';
import { mesh, type Mats } from '../flight/craft';
import { DEG } from '../sim/artemis2/constants';
import type { Rover, RoverSpec } from '../sim/world/rover';

const MODE = { drive: 'DRIVE', crab: 'CRAB', spin: 'SPIN', step: 'CRAWL' };

/** The driver's console: a live screen with speed, tilt and switches, seen in first person. */
export function buildConsole(m: Mats): { root: THREE.Group; draw: (r: Rover, spec: RoverSpec) => void } {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 300;
  const c = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const root = new THREE.Group();
  // The face leans back toward the driver, who looks along +x and down.
  root.rotation.set(0, -Math.PI / 2, 0);
  const face = new THREE.Group();
  face.rotation.x = -0.75;
  const shell = mesh(new THREE.BoxGeometry(0.72, 0.36, 0.08), m.dark, 0);
  shell.position.z = -0.045;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.3), new THREE.MeshBasicMaterial({ map }));
  face.add(shell, screen);
  root.add(face);

  const text = (s: string, x: number, y: number, size: number, color = '#f2f0ea', align: CanvasTextAlign = 'center') => {
    c.font = `700 ${size}px 'JetBrains Mono', monospace`;
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(s, x, y);
  };
  let wait = 0;
  return {
    root,
    draw(r, spec) {
      // A few times a second is enough to read, and cheap.
      if (wait-- > 0) return;
      wait = 5;
      c.fillStyle = '#07090b';
      c.fillRect(0, 0, 640, 300);
      const kmh = Math.abs(r.v) * 3.6;
      const max = 30;
      const at = (k: number) => (0.75 + 1.5 * k) * Math.PI;
      c.lineWidth = 12;
      c.strokeStyle = '#34383d';
      c.beginPath();
      c.arc(150, 158, 112, at(0), at(1));
      c.stroke();
      c.strokeStyle = '#f2f0ea';
      c.beginPath();
      c.arc(150, 158, 112, at(0), at(Math.min(1, kmh / max)) + 1e-3);
      c.stroke();
      for (let k = 0; k <= max; k += 5) {
        const a = at(k / max);
        text(String(k), 150 + Math.cos(a) * 84, 158 + Math.sin(a) * 84 + 7, 19, '#b4b1a9');
      }
      text(kmh.toFixed(0), 150, 178, 66);
      text('km/h', 150, 208, 20, '#b4b1a9');
      // Two little horizons: seen from the side and from behind.
      [[r.pitch, 'CLIMB'], [-r.roll, 'SIDE']].forEach(([angle, name], i) => {
        const [x, y] = [362 + i * 150, 88];
        c.save();
        c.beginPath();
        c.arc(x, y, 54, 0, 7);
        c.clip();
        c.fillStyle = '#1d2731';
        c.fillRect(x - 60, y - 60, 120, 120);
        c.translate(x, y);
        c.rotate(angle as number * (i ? -1 : -1));
        c.fillStyle = '#7a7264';
        c.fillRect(-90, 6, 180, 90);
        c.fillStyle = '#f2f0ea';
        c.fillRect(-24, -10, 48, 9);
        for (const w of [-17, 9]) c.fillRect(w, -1, 8, 8);
        c.restore();
        text(`${name} ${Math.abs((angle as number) / DEG).toFixed(0)}°`, x, 170, 21, Math.abs(angle as number) > 20 * DEG ? '#ef6c1f' : '#f2f0ea');
      });
      const lines: Array<[string, boolean]> = [['LIGHTS', r.lights], [MODE[r.mode], true], [r.stance === 'normal' ? 'HEIGHT' : r.stance.toUpperCase(), r.stance !== 'normal']];
      lines.forEach(([name, on], i) => {
        const x = 290 + i * 116;
        c.fillStyle = on ? '#f2f0ea' : '#1b1e21';
        c.fillRect(x, 198, 106, 38);
        text(name, x + 53, 225, 20, on ? '#000' : '#b4b1a9');
      });
      text(`${spec.name.toUpperCase()}   ${r.odometer.toFixed(0)} M`, 290, 272, 21, '#b4b1a9', 'left');
      map.needsUpdate = true;
    },
  };
}
