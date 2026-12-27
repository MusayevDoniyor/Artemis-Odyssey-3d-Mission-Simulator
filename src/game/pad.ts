import { keyFor } from './keymap';
import { MouseLook } from './look';
import { settings } from './settings';

/** Buttons of the standard layout, and the keys they press. Two keys never have work at the same moment. */
const BUTTONS: Record<number, string[]> = {
  0: ['Space'], 1: ['KeyG', 'KeyQ'], 2: ['KeyE'], 3: ['KeyV'], 4: ['KeyC'], 5: ['KeyN'], 6: ['KeyF'], 7: ['KeyR'],
  8: ['KeyM', 'KeyL'], 9: ['KeyP'], 10: ['KeyJ'], 11: ['KeyT'], 12: ['Digit1'], 13: ['Digit3'], 14: ['Digit4', 'Comma'], 15: ['Digit2', 'Period'],
};
export const PAD_HELP: Array<[button: string, job: string]> = [
  ['Left stick', 'Move, steer, throttle'],
  ['Right stick', 'Look around'],
  ['A', 'The next thing, or press what is chosen in a menu'],
  ['B', 'Autopilot, land by hand, plan a burn, drive the robot. Back in a menu'],
  ['X', 'Get on or off, shelter, ask Houston'],
  ['Y', 'First person, rocket camera, burn direction'],
  ['LB', 'Docking camera, rover height, burn step'],
  ['RB', 'Faster time, next event'],
  ['LT and RT', 'Down and up. Burn time. On the ground: lights, full power'],
  ['D-pad', 'Move in menus. Rover wheels. Left and right: slower and faster time'],
  ['View', 'Map. In free flight: leave this world'],
  ['Menu', 'Pause. On other pages: settings'],
  ['Left stick press', 'Jump'],
  ['Right stick press', 'Race, hold attitude'],
];

/** Places where the stick and the D-pad choose a button instead of flying. The first one on the page counts. */
const MENUS = ['dialog[open]', '.af-photo', '.af-pause', '.am-storm', '.af-moon', '.af-debrief', '.af-sheet', '.am-atlas', '.af-title', '.ha', '.so'];
const CONTROLS = 'button:not(:disabled), a[href], input:not(:disabled), select, summary';
const STICK = 0.45;
/** Pixels of mouse movement for each second with the stick all the way over. */
const LOOK = 480;

/** How far a stick is over, without the slack around its middle and gentle near it. */
export function ease(v: number): number {
  const over = Math.max(0, Math.abs(v) - 0.15) / 0.85;
  return Math.sign(v) * over * over;
}

function press(code: string, type: 'keydown' | 'keyup') {
  // The game turns the key back into its job, so the pad does not change when keys are moved.
  document.body.dispatchEvent(new KeyboardEvent(type, { code: keyFor(settings().keys, code), bubbles: true, cancelable: true }));
}

/** Moves the focus to the nearest control that way. */
function choose(menu: Element, x: number, y: number) {
  const now = document.activeElement as HTMLElement | null;
  if (now instanceof HTMLInputElement && now.type === 'range' && x) {
    if (x > 0) now.stepUp();
    else now.stepDown();
    now.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const all = [...menu.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) => el.checkVisibility());
  let best: HTMLElement | undefined;
  if (!now || !menu.contains(now) || now === menu) best = all.find((el) => el.matches('.af-go, .af-primary')) ?? all[0];
  else {
    const from = now.getBoundingClientRect();
    let least = Infinity;
    for (const el of all) {
      const to = el.getBoundingClientRect();
      const dx = (to.left + to.right - from.left - from.right) / 2;
      const dy = (to.top + to.bottom - from.top - from.bottom) / 2;
      const ahead = dx * x + dy * y;
      // Wide rows overlap, so only the gap between them counts as going sideways.
      const aside = x ? Math.max(0, to.top - from.bottom, from.top - to.bottom) : Math.max(0, to.left - from.right, from.left - to.right);
      const cost = ahead + aside * 3;
      if (el !== now && ahead > 2 && cost < least) [best, least] = [el, cost];
    }
  }
  best?.focus({ focusVisible: true } as FocusOptions);
}

function back(menu: Element) {
  if (menu instanceof HTMLDialogElement) menu.close();
  // The way back stands beside the title, not in it.
  else if (menu.matches('.af-title')) document.querySelector<HTMLElement>('.gs-back')?.click();
  else press(menu.matches('.af-pause, .af-photo') ? 'KeyP' : 'Escape', 'keydown');
}

/** Lets a gamepad press the game's keys, turn the view and move through menus. Returns the way to stop. */
export function watchPad(): () => void {
  let raf = 0;
  let last = 0;
  let was: Element | null | undefined;
  let steer = '';
  let again = 0;
  /** Keys held down for the game now. */
  let held = new Set<string>();
  /** Buttons still down from before a menu opened or closed: they must be let go first. */
  let stale = new Set<number>();
  let down = new Set<number>();

  const hold = (next: Set<string>) => {
    for (const code of held) if (!next.has(code)) press(code, 'keyup');
    const before = held;
    held = next;
    for (const code of next) if (!before.has(code)) press(code, 'keydown');
  };
  const drop = () => hold(new Set());

  const poll = (now: number) => {
    raf = requestAnimationFrame(poll);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard');
    if (!pad || !document.hasFocus()) {
      if (held.size) drop();
      was = undefined;
      return;
    }
    const pressed = new Set(pad.buttons.flatMap((b, i) => (b.pressed || b.value > 0.4 ? [i] : [])));
    const menu = MENUS.map((m) => document.querySelector(m)).find((m) => m) ?? null;
    if (menu !== was) {
      drop();
      stale = new Set(pressed);
      was = menu;
    }
    for (const i of stale) if (!pressed.has(i)) stale.delete(i);
    const fresh = (i: number) => pressed.has(i) && !stale.has(i);
    const hit = (i: number) => fresh(i) && !down.has(i);

    const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
    if (ease(rx) || ease(ry)) MouseLook.turnAll(ease(rx) * LOOK * dt, ease(ry) * LOOK * dt);
    const x = Number(lx > STICK) - Number(lx < -STICK);
    const y = Number(ly > STICK) - Number(ly < -STICK);
    const stick = [x > 0 && 'KeyD', x < 0 && 'KeyA', y > 0 && 'KeyS', y < 0 && 'KeyW'].filter((k) => k !== false);

    // The free camera flies with the same keys as the game.
    if (!menu || menu.matches('.af-photo')) {
      if (menu && hit(1)) back(menu);
      else hold(new Set([...stick, ...[...pressed].filter((i) => fresh(i) && !(menu && i === 1)).flatMap((i) => BUTTONS[i] ?? [])]));
    } else {
      const dx = Number(fresh(15)) - Number(fresh(14)) || (Math.abs(lx) >= Math.abs(ly) ? x : 0);
      const dy = Number(fresh(13)) - Number(fresh(12)) || (Math.abs(ly) > Math.abs(lx) ? y : 0);
      const way = `${dx},${dy}`;
      if (way !== steer) again = now + 400;
      if ((dx || dy) && (way !== steer || now > again)) {
        if (way === steer) again = now + 120;
        choose(menu, dx, dx ? 0 : dy);
      }
      steer = way;
      const on = document.activeElement;
      if (hit(0) && on && on !== document.body && menu.contains(on) && on.matches(CONTROLS)) (on as HTMLElement).click();
      else if (hit(0)) {
        press('Space', 'keydown');
        press('Space', 'keyup');
      } else if (hit(9) && !menu.matches('dialog, .af-pause')) press('KeyO', 'keydown');
      else if (hit(1) || hit(9)) back(menu);
    }
    down = pressed;
  };
  raf = requestAnimationFrame(poll);
  window.addEventListener('blur', drop);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('blur', drop);
    drop();
  };
}
