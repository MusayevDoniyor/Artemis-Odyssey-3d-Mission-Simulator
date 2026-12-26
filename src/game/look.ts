/** Mouse look is the same in every mission: mouse right turns the view right. Players who want the opposite can say so. */
const KEY = 'artemisWorlds.invertMouse';
let sign = 1;
try {
  if (localStorage.getItem(KEY) === '1') sign = -1;
} catch {
  // Storage may be blocked; the normal direction is used.
}
export const look = {
  get inverted(): boolean {
    return sign < 0;
  },
  toggle(): void {
    sign = -sign;
    try {
      localStorage.setItem(KEY, sign < 0 ? '1' : '0');
    } catch {
      // The choice still holds until the page closes.
    }
  },
};

/** Radians of turn and tilt for each pixel, the same in every scene. */
const TURN = 0.005;
const TILT = 0.004;

/**
 * Where a camera stands, as a unit step away from what it looks at.
 * Heading 0 looks along +x and grows to the right, tilt grows as the view looks further down.
 * Every scene places its camera with this, so `heading += right` turns the view right everywhere.
 */
export function behind(heading: number, tilt: number): [number, number, number] {
  return [-Math.cos(heading) * Math.cos(tilt), Math.sin(tilt), -Math.sin(heading) * Math.cos(tilt)];
}

/**
 * Turns the view with the mouse: either while a button is held, or, after Shift, with no button at all.
 * `onMove` gets radians, right and down positive, already in the direction the player chose.
 */
export class MouseLook {
  onMove: (right: number, down: number) => void = () => {};
  onLock: () => void = () => {};
  private dragging = false;
  private moved = -Infinity;

  constructor(private canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', this.down);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointermove', this.move);
    document.addEventListener('pointerlockchange', this.change);
  }
  dispose() {
    this.release();
    this.canvas.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointermove', this.move);
    document.removeEventListener('pointerlockchange', this.change);
  }
  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }
  /** The player is not looking around: no button held and the mouse still for a moment. */
  get resting(): boolean {
    return !this.dragging && performance.now() - this.moved > 1200;
  }
  toggle() {
    if (this.locked) this.release();
    // Browsers refuse a new lock for about a second after Esc; the next press works. Older ones return nothing.
    else void Promise.resolve(this.canvas.requestPointerLock() as Promise<void> | undefined).catch(() => {});
  }
  release() {
    if (this.locked) document.exitPointerLock();
  }
  private down = () => { this.dragging = true; };
  private up = () => { this.dragging = false; };
  private change = () => this.onLock();
  private move = (e: PointerEvent) => {
    // The button may have been let go outside the window.
    if (!e.buttons) this.dragging = false;
    if (!this.dragging && !this.locked) return;
    this.moved = performance.now();
    this.onMove(e.movementX * sign * TURN, e.movementY * sign * TILT);
  };
}
