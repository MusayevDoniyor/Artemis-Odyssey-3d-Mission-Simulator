import * as THREE from 'three';
import { drawFlag, flagOf } from './flags';
import type { Livery } from './livery';

/** Round part of a rocket that can be painted, metres above the origin of `on`. */
export interface Skin {
  on: THREE.Object3D;
  r: number;
  y0: number;
  y1: number;
  /** Colour it was built with. */
  color: number;
}
type Pen = CanvasRenderingContext2D;
const FONT = '"Plus Jakarta Sans", sans-serif';
/** Letters are drawn on canvases, which do not wait for the font by themselves. */
export const letters = (): Promise<unknown> => document.fonts.load(`700 64px ${FONT}`).catch(() => null);
/** Colour and shine of painted metal. */
export function coat(p: THREE.MeshStandardMaterial, color: number, finish: Livery['finish']): THREE.MeshStandardMaterial {
  if (color >= 0) p.color.setHex(color);
  if (finish !== 'original') Object.assign(p, { matte: { metalness: 0, roughness: 0.95 }, gloss: { metalness: 0.1, roughness: 0.16 }, metal: { metalness: 0.92, roughness: 0.26 } }[finish]);
  return p;
}
/** The same materials with the panels and the metal trim repainted. */
export function repainted<T extends { paint: THREE.MeshStandardMaterial; gold: THREE.MeshStandardMaterial }>(m: T, look: Livery): T {
  return { ...m, paint: coat(m.paint.clone(), look.body, look.finish), gold: coat(m.gold.clone(), look.nose, 'original') };
}
const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
/** Black or white, whichever reads better on a colour. */
function ink(on: number): string {
  const c = new THREE.Color(on);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.24 ? '#16181b' : '#f4f1ea';
}

function star(c: Pen, x: number, y: number, r: number) {
  c.beginPath();
  for (let i = 0; i < 10; i++) c.lineTo(x + Math.sin((i * Math.PI) / 5) * r * (i % 2 ? 0.382 : 1), y - Math.cos((i * Math.PI) / 5) * r * (i % 2 ? 0.382 : 1));
  c.fill();
}
/** Paint that lies on another surface without fighting it for depth. */
function decal(canvas: HTMLCanvasElement): THREE.MeshStandardMaterial {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}
/** Curved sheet just outside a round wall. `draw` works in metres, from the top left. */
function sheet(skin: Skin, gap: number, order: number, y0: number, y1: number, wide: number, at: number[], draw: (c: Pen, w: number, h: number) => void) {
  const h = y1 - y0;
  const scale = Math.min(1024 / wide, 2048 / h, 160);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(wide * scale));
  canvas.height = Math.max(2, Math.round(h * scale));
  const c = canvas.getContext('2d')!;
  c.scale(canvas.width / wide, canvas.height / h);
  draw(c, wide, h);
  const paint = decal(canvas);
  const r = skin.r + gap;
  const arc = Math.min(Math.PI * 2, wide / skin.r);
  for (const a of at) {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, Math.ceil(arc * 12), 1, true, a - arc / 2, arc), paint);
    o.position.y = (y0 + y1) / 2 - skin.on.position.y;
    o.receiveShadow = true;
    o.renderOrder = order;
    skin.on.add(o);
  }
}

function emblem(c: Pen, kind: Livery['emblem'], x: number, y: number, r: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(r, r);
  c.strokeStyle = c.fillStyle = color;
  c.lineWidth = 0.13;
  if (kind === 'star') star(c, 0, 0.05, 0.95);
  else if (kind === 'moon') {
    c.beginPath();
    c.rect(-2, -2, 4, 4);
    c.arc(0.36, 0, 0.7, 0, 7);
    c.clip('evenodd');
    c.beginPath();
    c.arc(0, 0, 0.85, 0, 7);
    c.fill();
  }
  else if (kind === 'bolt') c.fill(new Path2D('M.2 -1-.6 .15H-.05L-.25 1 .6 -.25H.05z'));
  else if (kind === 'heart') c.fill(new Path2D('M0 .85C-1.6 -.3 -.75 -1.25 0 -.5C.75 -1.25 1.6 -.3 0 .85z'));
  else if (kind === 'planet') {
    c.beginPath();
    c.arc(0, 0, 0.55, 0, 7);
    c.fill();
    c.rotate(-0.4);
    // The far half of the ring runs behind the planet.
    c.beginPath();
    c.ellipse(0, 0, 0.95, 0.3, 0, -0.62, Math.PI + 0.62);
    c.stroke();
  } else if (kind === 'atom') {
    for (let i = 0; i < 3; i++) {
      c.rotate(Math.PI / 3);
      c.beginPath();
      c.ellipse(0, 0, 0.9, 0.34, 0, 0, 7);
      c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, 0.17, 0, 7);
    c.fill();
  }
  c.restore();
}

function words(c: Pen, text: string, sideways: boolean, x: number, y: number, w: number, h: number, color: string) {
  c.save();
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.translate(x + w / 2, y);
  // Capitals of this font are 0.7 of its size tall. Tiny font sizes are rounded by browsers, so it is drawn large and scaled.
  const one = (s: string, px: number, py: number, size: number) => {
    c.save();
    c.translate(px, py);
    c.scale(size / 100, size / 100);
    c.fillText(s, 0, 0);
    c.restore();
  };
  c.font = `700 100px ${FONT}`;
  if (sideways) {
    const size = Math.min(w / 0.85, (h / c.measureText(text).width) * 100);
    c.translate(0, h / 2);
    c.rotate(-Math.PI / 2);
    one(text, 0, size * 0.35, size);
  } else {
    // An apostrophe stays beside its letter, as in O'ZBEKISTON.
    const list = text.match(/.['’‘ʻ`]?/gu)!;
    const widest = Math.max(...list.map((s) => c.measureText(s).width)) / 100;
    const size = Math.min(w / widest, h / list.length / 0.86);
    list.forEach((s, i) => one(s, 0, size * (0.7 + i * 0.86), size));
  }
  c.restore();
}

/** A flat sign for a machine or a suit: the flag and the words, side by side or one above the other. */
export function sign(look: Livery, w: number, h: number, ground: number, what: { flag?: boolean; text?: boolean; back?: number } = { flag: true, text: true }): THREE.MeshStandardMaterial | null {
  const flag = what.flag ? flagOf(look.flag) : undefined;
  const text = what.text ? look.text.trim() : '';
  if (!flag && !text) return null;
  const scale = 512 / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  if (what.back !== undefined) {
    c.fillStyle = css(what.back);
    c.fillRect(0, 0, w, h);
  }
  const beside = w / h > 2.4;
  const [fw0, fh0] = !text ? [w, h] : beside ? [w * 0.36, h] : [w, h * 0.62];
  let used = 0;
  if (flag) {
    const fw = Math.min(fw0, fh0 * flag.ratio);
    const fh = fw / flag.ratio;
    drawFlag(c, flag, beside && text ? 0 : (w - fw) / 2, text && !beside ? 0 : (h - fh) / 2, fw, fh);
    used = beside ? fw + w * 0.04 : fh + h * 0.06;
  }
  if (text) {
    const [x, y, tw, th] = beside ? [used, 0, w - used, h] : [0, used, w, h - used];
    c.font = `700 100px ${FONT}`;
    const size = Math.min(th / 0.8, (tw / c.measureText(text).width) * 100);
    c.fillStyle = look.letters >= 0 ? css(look.letters) : ink(ground);
    c.textAlign = 'center';
    c.translate(x + tw / 2, y + th / 2 + size * 0.35);
    c.scale(size / 100, size / 100);
    c.fillText(text, 0, 0);
  }
  return decal(canvas);
}
/** A sign on a flat wall that faces +z, or -z when turned. */
export function board(look: Livery, w: number, h: number, ground: number, x: number, y: number, z: number): THREE.Mesh[] {
  const paint = sign(look, w, h, ground);
  if (!paint) return [];
  return [1, -1].map((side) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paint);
    o.position.set(x, y, side * z);
    if (side < 0) o.rotation.y = Math.PI;
    o.receiveShadow = true;
    return o;
  });
}

/** Flag, then words, then emblem, from the top down on both given sides. */
export function label(look: Livery, skin: Skin, at: number[], what: { flag?: boolean; text?: string; emblem?: boolean }, room = 1.7) {
  const flag = what.flag ? flagOf(look.flag) : undefined;
  const text = what.text?.trim() ?? '';
  const sign = what.emblem && look.emblem !== 'none';
  const h = skin.y1 - skin.y0;
  if ((!flag && !text && !sign) || h < 0.8) return;
  const wide = Math.min(skin.r * room, h * 1.4);
  const color = look.letters >= 0 ? css(look.letters) : ink(skin.color);
  sheet(skin, 0.05 + skin.r * 0.004, 2, skin.y0, skin.y1, wide, at, (c, w) => {
    let y = 0;
    const gap = Math.min(w * 0.18, h * 0.05);
    if (flag) {
      const fw = Math.min(w, h * (text || sign ? 0.34 : 0.9) * flag.ratio);
      const fh = fw / flag.ratio;
      const top = text || sign ? 0 : (h - fh) / 2;
      drawFlag(c, flag, (w - fw) / 2, top, fw, fh);
      y = fh + gap;
    }
    const r = sign ? Math.min(w * 0.42, (h - y) * (text ? 0.14 : 0.46)) : 0;
    if (text) words(c, text, look.sideways, w * 0.08, y, w * 0.84, h - y - (sign ? r * 2 + gap : 0), color);
    if (sign) emblem(c, look.emblem, w / 2, text ? h - r : y + r, r, css(look.accent));
  });
}

/** Paint that runs all the way round. */
export function pattern(look: Livery, skin: Skin, top: boolean) {
  const { r, y0, y1 } = skin;
  if (look.pattern === 'none' || y1 - y0 < 0.5) return;
  const color = css(look.accent);
  sheet(skin, 0.015, 1, y0, y1, Math.PI * 2 * r, [Math.PI], (c, w, h) => {
    c.fillStyle = color;
    const s = w / 16;
    if (look.pattern === 'stripes') for (let i = 0; i < 4; i++) c.fillRect((i + 0.2) * (w / 4), 0, s * 0.8, h), c.fillRect((i + 0.2) * (w / 4) + s, 0, s * 0.25, h);
    else if (look.pattern === 'rings') {
      const y = top ? 0 : h;
      for (const [from, t] of [[0.15, 0.6], [0.95, 0.25], [1.4, 0.12]]) c.fillRect(0, top ? y + from * r : y - (from + t) * r, w, t * r);
    } else if (look.pattern === 'checks') {
      for (let i = 0; i < 16; i++) for (let k = 0; k < 3; k++) if ((i + k) % 2) c.fillRect(i * s, top ? k * s : h - (k + 1) * s, s, s);
    } else if (look.pattern === 'swirl') {
      const rise = w * 0.9;
      for (let i = -1; i <= Math.ceil(h / rise) * 2; i++) {
        const y = (i * rise) / 2;
        c.beginPath();
        c.moveTo(0, y + rise);
        c.lineTo(w, y);
        c.lineTo(w, y + rise * 0.16);
        c.lineTo(0, y + rise * 1.16);
        c.fill();
      }
    } else if (look.pattern === 'stars') {
      const step = w / 8;
      for (let y = step / 2, k = 0; y < h; y += step, k++) for (let i = 0; i < 8; i++) star(c, (i + (k % 2 ? 0.75 : 0.25)) * step, y, step * 0.2);
    } else {
      const f = flagOf(look.flag);
      if (f) for (let i = 0; i < 2; i++) drawFlag(c, f, (i * w) / 2, 0, w / 2, h);
    }
  });
}

/** Frees what a rocket that is no longer shown held on the graphics card. */
export function freeModel(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const m = o.material as THREE.MeshStandardMaterial;
    // Drawn for this one model; the graphics card gets it again should another still use it.
    if (m.map instanceof THREE.CanvasTexture) {
      m.map.dispose();
      m.dispose();
    }
  });
}
