import { Key } from '../game/keys';
import { MenuKeys } from '../game/SettingsWindow';

export function Controls() {
  return (
    <dl className="af-keys">
      <dt><Key of="A" /> <Key of="D" /></dt><dd>Tilt, turn, roll</dd>
      <dt><Key of="W" /> <Key of="S" /></dt><dd>Throttle during launch</dd>
      <dt><kbd>Space</kbd></dt><dd>The next order, or skip ahead. Engineers hold it to fire the engine</dd>
      <dt><Key of="N" /></dt><dd>Jump to the next event</dd>
      <dt><Key of="M" /></dt><dd>Swap map and spacecraft</dd>
      <dt><Key of="," /> <Key of="." /></dt><dd>Slower, faster time</dd>
      <dt><Key of="G" /></dt><dd>Autopilot during launch</dd>
      <dt><Key of="W" /> <Key of="S" /></dt><dd>Engineers: change the planned burn. The panel shows its other keys</dd>
      <dt><kbd>Shift</kbd></dt><dd>Look with the mouse without holding a button. Press again to free it</dd>
      <dt>Mouse</dt><dd>Hold a button and drag to look around, wheel to zoom</dd>
      <MenuKeys />
    </dl>
  );
}
