import { hint } from '../game/keys';
import { Flown } from '../game/level';
import type { Rules } from '../sim/common/rules';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PhotoButton } from '../game/PhotoBar';
import type { PhotoCamera } from '../game/photo';
import { MissionsLink, SettingsButton, SoundButton } from '../game/SettingsWindow';

/** What the shared screens need from an engine. */
interface Host {
  mission: { log: Array<{ text: string; tone: 'info' | 'bad' }>; warp: number };
  paused: boolean;
  logAge: number;
  scene: { photo: PhotoCamera };
  next(): string | null;
  run(): void;
  hold(code: string, on: boolean): void;
  togglePause(): void;
}

/** Labels of the main button while there is nothing to decide. */
const SPEED = new Set(['Skip ahead', 'Normal speed', 'Skip the count']);
export function Read({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return <div className={`af-read ${alert ? 'alert' : ''}`}><span>{label}</span><b>{value}</b></div>;
}
export function Hold({ engine, k, children }: { engine: Host; k: string; children: ReactNode }) {
  const off = () => engine.hold(k, false);
  return (
    <button className="af-press" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); engine.hold(k, true); }}
      onPointerUp={off} onPointerCancel={off} onLostPointerCapture={off}>{children}</button>
  );
}

export interface StepText { title: string; goal: string; how: string; why: string }
/** Current step, time and sound, messages, and the pause sheet around one mission's own panels. */
export function Frame({ engine, text, alert, urgent = true, keys, restart, leave, panel, children }: {
  engine: Host; text: StepText; alert?: string | null; urgent?: boolean; keys: ReactNode;
  restart: () => void; leave: () => void; panel: ReactNode; children?: ReactNode;
}) {
  const [help, setHelp] = useState(false);
  const { log, warp } = engine.mission;
  const last = log[log.length - 1];
  const next = engine.next();
  return (
    <>
      <section className="af-step" aria-live="polite">
        <h2>{text.title}</h2>
        <p>{text.goal}</p>
        {text.how && <p className="af-how">{hint(text.how)}</p>}
        <button className="af-link" aria-expanded={help} onClick={() => setHelp(!help)}>{help ? 'Hide the physics' : 'Why?'}</button>
        {help && <p className="af-why">{text.why}</p>}
      </section>
      <section className="af-time am-sys">
        {warp > 1 && <span className="af-rate">{warp}× time</span>}
        <SoundButton />
        <button onClick={() => engine.togglePause()}>Pause <kbd>P</kbd></button>
      </section>
      {alert ? <p className="af-log bad" role="alert">{hint(alert)}</p>
        : last && engine.logAge < 7 && <p className={`af-log ${last.tone}`} role="status">{hint(last.text)}</p>}
      {children}
      <section className="af-panel af-bottom am-bottom">
        {panel}
        {next && <button className={`af-action ${urgent && !SPEED.has(next) ? 'ready' : ''}`} onClick={() => engine.run()}>{next} <kbd>Space</kbd></button>}
      </section>
      {engine.paused && (
        <div className="af-pause" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          {keys}
          <button className="af-go" autoFocus onClick={() => engine.togglePause()}>Resume</button>
          <button className="af-quiet" onClick={restart}>Start over</button>
          <PhotoButton photo={engine.scene.photo} />
          <SettingsButton />
          <button className="af-quiet" onClick={leave}>Leave to title</button>
          <MissionsLink />
        </div>
      )}
    </>
  );
}

interface Row { label: string; value: string; points: number; max: number }
export function Report({ title, on, lost, rows, score, children, actions }: { title: string; on: Rules; lost: boolean; rows: Row[]; score: number; children: ReactNode; actions: ReactNode }) {
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => sheet.current?.focus(), []);
  return (
    <section className="af-debrief" ref={sheet} tabIndex={-1}>
      <h2>{title}</h2>
      {children}
      {rows.length > 0 && (
        <table>
          <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.value}</td><td className="num">{r.points}<i>/{r.max}</i></td></tr>)}</tbody>
          <tfoot><tr><th scope="row" colSpan={2}>Score</th><td className="num">{score}</td></tr></tfoot>
        </table>
      )}
      <Flown on={on} lost={lost} />
      <div className="af-row">{actions}</div>
    </section>
  );
}
