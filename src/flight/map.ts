import { DEG, EARTH, MOON } from '../sim/artemis2/constants';
import type { BurnPlan, Prediction } from '../sim/artemis2/flight';
import { moonPosition } from '../sim/artemis2/gravity';
import type { Mission } from '../sim/artemis2/mission';
import { SUN_ANGLE } from './sun';

/** Longitude of the pad: it faces +X at liftoff. */
const PAD_LONGITUDE = 80.6 * DEG;
const LINE = '#f2f0ea';
const SIGNAL = '#ef6c1f';
const FAINT = 'rgba(242,240,234,0.22)';
const FONT = '500 11px "JetBrains Mono", monospace';

export const km = (m: number) => `${Math.round(m / 1000).toLocaleString('en-US')} km`;

/** Turns a rectangular planet map into a round picture. Earth is seen from above the North Pole, the Moon face-on. */
function disc(url: string, polar: boolean): HTMLCanvasElement {
  const N = 256;
  const out = document.createElement('canvas');
  out.width = out.height = N;
  const img = new Image();
  img.onload = () => {
    const src = document.createElement('canvas');
    const W = (src.width = 512);
    const H = (src.height = 256);
    const s = src.getContext('2d', { willReadFrequently: true })!;
    s.drawImage(img, 0, 0, W, H);
    const from = s.getImageData(0, 0, W, H).data;
    const c = out.getContext('2d')!;
    const to = c.createImageData(N, N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = (i + 0.5) / (N / 2) - 1;
        const y = 1 - (j + 0.5) / (N / 2);
        const r = Math.hypot(x, y);
        if (r > 1) continue;
        const z = Math.sqrt(1 - r * r);
        const lon = polar ? Math.atan2(y, x) : Math.atan2(x, z);
        const lat = polar ? Math.asin(z) : Math.asin(y);
        const u = Math.floor((lon / (2 * Math.PI) + 0.5) * W) % W;
        const v = Math.min(H - 1, Math.floor((0.5 - lat / Math.PI) * H));
        const a = (v * W + u) * 4;
        const b = (j * N + i) * 4;
        for (let k = 0; k < 3; k++) to.data[b + k] = Math.min(255, from[a + k] * (polar ? 1.5 : 1.25));
        to.data[b + 3] = r > 0.985 ? 150 : 255;
      }
    }
    c.putImageData(to, 0, 0);
  };
  img.src = url;
  return out;
}

interface Frame { x: number; y: number; scale: number; turn: number }

/** Top-down orbit chart at true scale. */
export class OrbitMap {
  zoom = 1;
  private frame: Frame | null = null;
  private small = false;
  private earth = disc('/assets/planets/earth.jpg', true);
  private moon = disc('/assets/planets/moon.jpg', false);

  constructor(private canvas: HTMLCanvasElement) {}

  reset() {
    this.frame = null;
    this.zoom = 1;
  }

  /** `left` and `clear` are the widths in CSS pixels covered by panels on each side. */
  draw(m: Mission, planned: { plan: BurnPlan; prediction: Prediction } | null, dt: number, left: number, clear: number) {
    const c = this.canvas.getContext('2d')!;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    // The canvas is briefly tiny while the layout switches views.
    if (w - clear - left < 100 || h < 100) return;
    if (this.canvas.width !== Math.round(w * ratio) || this.canvas.height !== Math.round(h * ratio)) {
      this.canvas.width = Math.round(w * ratio);
      this.canvas.height = Math.round(h * ratio);
    }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    const small = w < 420;
    if (small !== this.small) this.frame = null;
    this.small = small;
    const f = m.flight;
    const paths = [m.track, m.prediction?.path ?? [], planned?.prediction.path ?? []];
    const goal = this.fit(m, paths, planned?.prediction ?? m.prediction, w - clear - left, h, small);
    if (!this.frame) this.frame = goal;
    const k = 1 - Math.exp(-dt * 5);
    this.frame.x += (goal.x - this.frame.x) * k;
    this.frame.y += (goal.y - this.frame.y) * k;
    this.frame.scale *= Math.pow(goal.scale / this.frame.scale, k);
    this.frame.turn += Math.atan2(Math.sin(goal.turn - this.frame.turn), Math.cos(goal.turn - this.frame.turn)) * k;
    const { x: cx, y: cy, scale, turn } = this.frame;
    const ct = Math.cos(turn);
    const st = Math.sin(turn);
    const px = (x: number, y: number) => (w - clear + left) / 2 + ((x - cx) * ct - (y - cy) * st) * scale;
    const py = (x: number, y: number) => h / 2 - ((x - cx) * st + (y - cy) * ct) * scale;
    const circle = (x: number, y: number, r: number) => {
      c.beginPath();
      c.arc(px(x, y), py(x, y), r, 0, Math.PI * 2);
    };
    const label = (text: string, x: number, y: number, color = LINE, dx = 10, dy = 4) => {
      if (small) return;
      c.font = FONT;
      const width = c.measureText(text).width;
      const at = px(x, y) + dx + width > w - clear - 8 ? px(x, y) - dx - width : px(x, y) + dx;
      c.fillStyle = 'rgba(0,0,0,0.72)';
      c.fillRect(at - 3, py(x, y) + dy - 11, width + 6, 15);
      c.fillStyle = color;
      c.fillText(text, at, py(x, y) + dy);
    };
    const trace = (p: number[], color: string, width: number, dash: number[] = []) => {
      if (p.length < 6) return;
      c.strokeStyle = color;
      c.lineWidth = width;
      c.setLineDash(dash);
      c.beginPath();
      for (let i = 0; i < p.length; i += 3) c.lineTo(px(p[i], p[i + 1]), py(p[i], p[i + 1]));
      c.stroke();
      c.setLineDash([]);
    };

    c.strokeStyle = FAINT;
    c.lineWidth = 1;
    circle(0, 0, MOON.distance * scale);
    c.stroke();

    const re = Math.max(3, EARTH.radius * scale);
    const body = (x: number, y: number, r: number, picture: HTMLCanvasElement, spin: number) => {
      c.save();
      c.translate(px(x, y), py(x, y));
      if (r < 5) {
        c.fillStyle = '#9fb4c4';
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.fill();
      } else {
        c.rotate(-spin - turn);
        c.drawImage(picture, -r, -r, 2 * r, 2 * r);
        // The half facing away from the Sun.
        c.rotate(spin - SUN_ANGLE);
        c.fillStyle = 'rgba(0,0,0,0.62)';
        c.beginPath();
        c.arc(0, 0, r + 0.5, Math.PI / 2, Math.PI * 1.5);
        c.fill();
      }
      c.restore();
    };
    body(0, 0, re, this.earth, PAD_LONGITUDE + (m.time / 86_164) * 2 * Math.PI);
    if (re > 40) {
      c.strokeStyle = FAINT;
      circle(0, 0, (EARTH.radius + EARTH.entryInterface) * scale);
      c.stroke();
    }
    label('EARTH', 0, 0, LINE, re + 8);

    trace(m.track, 'rgba(242,240,234,0.42)', 1.25);
    const now = m.prediction;
    if (now && m.phase === 'orbit') trace(now.path, LINE, 1.5);
    if (planned) trace(planned.prediction.path, SIGNAL, 1.75, [6, 4]);

    const t = m.time;
    const moon = moonPosition(t);
    body(moon.x, moon.y, Math.max(3, MOON.radius * scale), this.moon, 0);
    label('MOON', moon.x, moon.y);
    const pass = planned ? planned.prediction.moon : m.flyby ? null : now?.moon;
    if (pass) {
      const at = moonPosition(pass.t);
      c.strokeStyle = planned ? SIGNAL : LINE;
      circle(at.x, at.y, Math.max(4, MOON.radius * scale));
      c.stroke();
      label(`Moon pass ${km(pass.altitude)}`, at.x, at.y, planned ? SIGNAL : LINE, 12, 18);
    }

    if (f && m.phase === 'orbit') {
      if (planned) {
        const p = planned.prediction.path;
        let i = 0;
        while (i < p.length - 3 && p[i + 2] < planned.plan.t) i += 3;
        c.fillStyle = SIGNAL;
        circle(p[i], p[i + 1], 4.5);
        c.fill();
        label('Burn', p[i], p[i + 1], SIGNAL, 10, -8);
      }
      c.save();
      c.translate(px(f.x, f.y), py(f.x, f.y));
      c.rotate(-m.heading - turn);
      c.fillStyle = '#000';
      c.strokeStyle = LINE;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(11, 0);
      c.lineTo(-7, 6);
      c.lineTo(-4, 0);
      c.lineTo(-7, -6);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
      if (Math.hypot(f.x, f.y) * scale > 70) label('Orion', f.x, f.y, LINE, 14, 4);
    }
    const shown = planned?.prediction ?? now;
    if (!small && shown?.moon && m.phase === 'orbit') this.drawFlyby(c, shown, w - clear - 92, h - 196, turn, planned ? SIGNAL : LINE);
  }

  private fit(m: Mission, paths: number[][], ahead: Prediction | null, w: number, h: number, small: boolean): Frame {
    // With a lunar pass in view, lay the Earth-Moon line across the screen.
    const goal = ahead?.moon ?? null;
    const seen = m.flyby ? moonPosition(m.flyby.t) : goal && moonPosition(goal.t);
    const turn = seen ? -Math.atan2(seen.y, seen.x) : 0;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    let [x0, x1, y0, y1] = [-EARTH.radius, EARTH.radius, -EARTH.radius, EARTH.radius];
    const grow = (ix: number, iy: number) => {
      const x = ix * c - iy * s;
      const y = ix * s + iy * c;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    };
    for (const p of m.phase === 'orbit' ? paths.slice(1) : paths.slice(0, 1)) {
      for (let i = 0; i < p.length; i += 3) if (Math.hypot(p[i], p[i + 1]) < 520_000_000) grow(p[i], p[i + 1]);
    }
    if (m.flight) grow(m.flight.x, m.flight.y);
    const pad = small ? 18 : 90;
    const scale = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad - (small ? 0 : 80)) / (y1 - y0));
    const u = Math.min(1, Math.max(0, Math.log2(this.zoom)));
    const at = m.flight ?? { x: 0, y: 0 };
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    return {
      x: (mx * c + my * s) * (1 - u) + at.x * u,
      y: (my * c - mx * s) * (1 - u) + at.y * u,
      scale: scale * this.zoom,
      turn,
    };
  }

  /** The same path seen from the Moon: how close, and how hard it bends. */
  private drawFlyby(c: CanvasRenderingContext2D, p: Prediction, x: number, y: number, turn: number, color: string) {
    const R = 64;
    const [ct, st] = [Math.cos(turn), Math.sin(turn)];
    const s = R / Math.max(16_000_000, (p.moon!.altitude + MOON.radius) * 2.2);
    c.save();
    c.beginPath();
    c.arc(x, y, R, 0, Math.PI * 2);
    c.fillStyle = '#000';
    c.fill();
    c.strokeStyle = FAINT;
    c.stroke();
    c.clip();
    const r = MOON.radius * s;
    c.drawImage(this.moon, x - r, y - r, 2 * r, 2 * r);
    c.strokeStyle = color;
    c.lineWidth = 1.5;
    c.beginPath();
    for (let i = 0; i < p.path.length; i += 3) {
      const o = moonPosition(p.path[i + 2]);
      const dx = (p.path[i] - o.x) * s;
      const dy = (p.path[i + 1] - o.y) * s;
      c.lineTo(x + dx * ct - dy * st, y - dx * st - dy * ct);
    }
    c.stroke();
    c.restore();
    c.font = FONT;
    c.fillStyle = LINE;
    c.textAlign = 'center';
    c.fillText('Seen from the Moon', x, y - R - 8);
    c.textAlign = 'left';
  }
}
