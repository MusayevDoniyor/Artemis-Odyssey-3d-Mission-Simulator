import { useEffect, useRef, useState } from 'react';
import { soundSynth } from './audio';
import { change, DEFAULTS, onSettings, settings, useSettings, type QualityLevel } from './settings';
import './settings.css';

const OPEN = 'artemis-settings';
export function SettingsButton() {
  return <button className="af-quiet gs-button" onClick={() => window.dispatchEvent(new Event(OPEN))}>Settings <kbd>O</kbd></button>;
}
/** The way out, for the pause windows. */
export const MissionsLink = () => <a className="af-quiet" href="/">All missions</a>;
/** Keys that work the same on every page. Esc also pauses, but in full screen the browser may use it to leave. */
export function MenuKeys() {
  return (
    <>
      <dt><kbd>P</kbd></dt><dd>Pause</dd>
      <dt><kbd>O</kbd></dt><dd>Settings</dd>
    </>
  );
}
/** Silences everything at once, or brings it back. */
export function SoundButton() {
  const { muted } = useSettings();
  return <button onClick={() => change({ muted: !muted })} aria-pressed={muted}>{muted ? 'Sound off' : 'Sound on'}</button>;
}

const QUALITY: Array<[QualityLevel, string, string]> = [
  ['auto', 'Auto', 'Starts sharp and steps down by itself when the game runs slowly.'],
  ['low', 'Low', 'For slow computers. Fewer pixels, no shadows and no glow. Choose this if the game stutters.'],
  ['medium', 'Medium', 'Shadows and glow at normal sharpness.'],
  ['high', 'High', 'As sharp as the screen allows. Needs a strong graphics card.'],
];
/** Full screen, with Esc left to the game where the browser allows it: a long press still leaves. */
async function fill() {
  await document.documentElement.requestFullscreen();
  await (navigator as { keyboard?: { lock?(keys: string[]): Promise<void> } }).keyboard?.lock?.(['Escape']);
}
const percent = (v: number) => `${Math.round(v * 100)}%`;

function Slider({ label, name, low = 0, high = 1, zero, tick }: { label: string; name: 'music' | 'sound' | 'mouse'; low?: number; high?: number; zero?: string; tick?: () => void }) {
  const value = useSettings()[name];
  return (
    <label className="gs-row">
      <span>{label}</span>
      <input type="range" min={low} max={high} step={0.05} value={value} onChange={(e) => { change({ [name]: Number(e.target.value) }); tick?.(); }} />
      <output>{zero && value === 0 ? zero : percent(value)}</output>
    </label>
  );
}
function Switch({ label, name, flip }: { label: string; name: 'muted' | 'invert' | 'shake' | 'fps'; flip?: boolean }) {
  const on = useSettings()[name] !== !!flip;
  return (
    <label className="gs-row">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={on} onChange={() => change({ [name]: !settings()[name] })} />
    </label>
  );
}

function Fps() {
  const text = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    let raf = 0;
    let since = performance.now();
    let frames = 0;
    const count = (now: number) => {
      raf = requestAnimationFrame(count);
      frames++;
      if (now - since < 500) return;
      text.current!.textContent = `${Math.round((frames * 1000) / (now - since))} FPS`;
      since = now;
      frames = 0;
    };
    raf = requestAnimationFrame(count);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <output className="gs-fps" ref={text} />;
}

/** One place for every choice, on every page: the window itself, its button on title pages, and what the choices act on. */
export function Settings() {
  const { quality, fps } = useSettings();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const apply = () => {
      const { muted, music, sound } = settings();
      soundSynth.configure(muted, music, sound);
    };
    apply();
    const off = onSettings(apply);
    // Browsers allow sound only after a click or a key.
    const unlock = () => soundSynth.unlockMusicOnGesture();
    const click = (e: MouseEvent) => { if ((e.target as Element).closest?.('button, a')) soundSynth.playClick(); };
    const hide = () => soundSynth.sleep(document.hidden);
    const leave = () => soundSynth.keepPlace();
    const show = () => setOpen(true);
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement && ['text', 'search', 'date'].includes(e.target.type);
      if (e.code === 'KeyO' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !document.querySelector('.af-photo')) show();
    };
    const resize = () => setFull(!!document.fullscreenElement);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('click', click);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    window.addEventListener(OPEN, show);
    window.addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', resize);
    return () => {
      off();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('click', click);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener(OPEN, show);
      window.removeEventListener('keydown', key);
      document.removeEventListener('fullscreenchange', resize);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    sheet.current!.showModal();
    // The game behind listens to the same keys; they stay in the window while it is open.
    const keep = (e: KeyboardEvent) => {
      e.stopPropagation();
      soundSynth.unlockMusicOnGesture();
      if (e.type === 'keydown' && e.code === 'KeyO' && !e.repeat) sheet.current?.close();
    };
    window.addEventListener('keydown', keep, true);
    window.addEventListener('keyup', keep, true);
    return () => {
      window.removeEventListener('keydown', keep, true);
      window.removeEventListener('keyup', keep, true);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    // Otherwise SPACE would press the settings button again instead of going on with the game.
    (document.activeElement as HTMLElement | null)?.blur();
  };
  return (
    <>
      {new URLSearchParams(window.location.search).has('mission') && <a className="gs-back" href="/">← All missions</a>}
      <div className="gs-corner"><SettingsButton /></div>
      {fps && <Fps />}
      {open && (
        <dialog className="gs" ref={sheet} aria-label="Settings" onClose={close}>
          <h2>Settings</h2>
          <h3>Sound</h3>
          <Slider label="Music" name="music" zero="Off" />
          <Slider label="Effects and engines" name="sound" zero="Off" tick={() => soundSynth.playClick()} />
          <Switch label="Mute everything" name="muted" />
          <h3>Graphics</h3>
          <div className="gs-levels" role="group" aria-label="Quality">
            {QUALITY.map(([id, name]) => <button key={id} aria-pressed={quality === id} onClick={() => change({ quality: id })}>{name}</button>)}
          </div>
          <p>{QUALITY.find(([id]) => id === quality)![2]}</p>
          <Switch label="Show frames per second" name="fps" />
          <Switch label="Camera shake" name="shake" />
          <h3>Mouse</h3>
          <Slider label="Speed" name="mouse" low={0.3} high={2.5} />
          <Switch label="Inverted: mouse right turns the view left" name="invert" />
          <div className="gs-end">
            <button className="gs-go" autoFocus onClick={() => sheet.current!.close()}>Done <kbd>O</kbd></button>
            {document.fullscreenEnabled && <button onClick={() => void (full ? document.exitFullscreen() : fill()).catch(() => {})}>{full ? 'Leave full screen' : 'Full screen'}</button>}
            <button onClick={() => change(DEFAULTS)}>Back to normal</button>
          </div>
          <p className="gs-credit">
            Music by <a href="https://www.scottbuckley.com.au" target="_blank" rel="noreferrer">Scott Buckley</a>: Aurora, Starfire, The Spaces Between, Descent, The Distant Sun. Released under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>, evened out in loudness and compressed. Effects by <a href="https://kenney.nl" target="_blank" rel="noreferrer">Kenney</a> (CC0) and NASA.
          </p>
        </dialog>
      )}
    </>
  );
}
