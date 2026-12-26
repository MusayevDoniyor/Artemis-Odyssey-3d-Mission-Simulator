import { MenuKeys } from '../game/SettingsWindow';

export function Controls() {
  return (
    <dl className="af-keys">
      <dt><kbd>A</kbd> <kbd>D</kbd></dt><dd>Tilt, turn, roll</dd>
      <dt><kbd>W</kbd> <kbd>S</kbd></dt><dd>Throttle during launch</dd>
      <dt><kbd>Space</kbd></dt><dd>The next order, or skip ahead. Engineers hold it to fire the engine</dd>
      <dt><kbd>N</kbd></dt><dd>Jump to the next event</dd>
      <dt><kbd>M</kbd></dt><dd>Swap map and spacecraft</dd>
      <dt><kbd>,</kbd> <kbd>.</kbd></dt><dd>Slower, faster time</dd>
      <dt><kbd>G</kbd></dt><dd>Autopilot during launch</dd>
      <dt><kbd>Shift</kbd></dt><dd>Look with the mouse without holding a button. Press again to free it</dd>
      <dt>Mouse</dt><dd>Hold a button and drag to look around, wheel to zoom</dd>
      <MenuKeys />
    </dl>
  );
}
