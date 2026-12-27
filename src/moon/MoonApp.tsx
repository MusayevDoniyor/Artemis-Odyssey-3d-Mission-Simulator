import { Flown, landing, LevelPicker, limits } from '../game/level';
import { useEffect, useRef, useState } from 'react';
import { PhotoBar } from '../game/PhotoBar';
import { useEngine } from '../game/useEngine';
import '../flight/flight.css';
import { MoonMission } from '../sim/lunar/mission';
import { Atlas } from './Atlas';
import { EX_LOSSES, LOSSES } from './content';
import { MoonEngine } from './engine';
import { Hud, MoonKeys } from './Hud';
import { loadSaved, type Mode } from './store';
import './moon.css';

const TITLES = { moon: 'land on the Moon', mars: 'Perseverance on Mars', free: 'free flight' };

export default function MoonApp({ mode, world }: { mode: Mode; world: string | null }) {
  const { canvas, engine } = useEngine((c, redraw) => new MoonEngine(c, mode, redraw), mode);
  useEffect(() => { document.title = `Artemis Odyssey: ${TITLES[mode]}`; }, [mode]);

  return (
    <main className={`af ${engine?.ready ? '' : 'af-wait'}`}>
      {mode !== 'free' && engine?.screen !== 'flight' && <img className="af-poster" src={`/assets/posters/${mode}.webp`} alt="" />}
      <canvas role="img" ref={canvas} className="af-main" aria-label="View of the craft and the ground" />
      {engine?.error && <p className="af-error" role="alert">{engine.error}</p>}
      {mode === 'free'
        ? engine?.screen === 'title' && <Atlas engine={engine} world={world} />
        : (!engine || engine.screen === 'title') && <Title engine={engine} mode={mode} />}
      {engine?.screen === 'flight' && (engine.scene.photo.on ? <PhotoBar photo={engine.scene.photo} /> : <Hud engine={engine} />)}
      {engine?.screen === 'debrief' && <Debrief engine={engine} />}
      {engine?.curtain && <div className="am-curtain" role="status"><p>{engine.curtain}</p></div>}
    </main>
  );
}

const INTRO = {
  moon: {
    title: 'Land on the Moon', cadet: 'You choose where to land, the computer flies there', engineer: 'You fly the last 300 m by hand and run the drill',
    lead: 'Leave Orion, land on Mons Mouton near the south pole, work outside with a rover and fly back. The ground is NASA’s laser map of the real place.',
    note: 'A scenario based on NASA’s plan for the first Artemis landing. Not a NASA product.',
  },
  mars: {
    title: 'Land on Mars', cadet: 'The computer lands. You choose the spot and send the rover', engineer: 'You open the parachute, fly the rockets and drive by hand',
    lead: 'Fall through the air of Mars at 5.4 km/s, land in Jezero crater and look for traces of an old lake. The ground is the map made for the real landing.',
    note: 'The landing follows 18 February 2021. The order of work on the ground is a scenario. Not a NASA product.',
  },
};

function Title({ engine, mode }: { engine: MoonEngine | null; mode: 'moon' | 'mars' }) {
  const [{ best, checkpoint }] = useState(() => loadSaved(mode));
  const text = INTRO[mode];
  return (
    <section className="af-title">
      <h1>{text.title}</h1>
      <p className="af-lead">{text.lead}</p>
      <div className="af-choices">
        {checkpoint && (
          <button className="af-choice af-primary" disabled={!engine?.ready} onClick={() => engine!.resume(checkpoint)}>
            <b>Continue</b><span>{checkpoint.label}</span>
          </button>
        )}
        <button className={`af-choice ${checkpoint ? '' : 'af-primary'}`} disabled={!engine?.ready} onClick={() => engine!.start('cadet')}>
          <b>Cadet</b><span>{text.cadet}{best.cadet !== undefined && `. Best ${best.cadet}`}</span>
        </button>
        <button className="af-choice" disabled={!engine?.ready} onClick={() => engine!.start('engineer')}>
          <b>Engineer</b><span>{text.engineer}{best.engineer !== undefined && `. Best ${best.engineer}`}</span>
        </button>
      </div>
      <LevelPicker fact={landing} />
      {!engine?.ready && !engine?.error && <p className="af-note" role="status">Loading the landing site…</p>}
      <details className="af-tools">
        <summary>Controls</summary>
        <MoonKeys />
      </details>
      <p className="af-note">{text.note}</p>
    </section>
  );
}

function Debrief({ engine }: { engine: MoonEngine }) {
  const m = engine.mission!;
  const r = m.result!;
  const moon = m instanceof MoonMission;
  const loss = moon ? r.cause && LOSSES[r.cause] : m.loss && EX_LOSSES[m.loss];
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus(), []);
  const s = m.surface;
  return (
    <section className="af-debrief" ref={panel} tabIndex={-1}>
      <h2>{loss ? loss.title : moon ? 'Back at Orion' : 'The samples are ready'}</h2>
      {loss ? (
        <>
          <p>{limits(loss.text, m.rules)}</p>
          {m.touchdown && r.cause !== 'stranded' && (
            <p>Touchdown at {m.touchdown.vertical.toFixed(1)} m/s, drifting {m.touchdown.horizontal.toFixed(1)} m/s, on a slope of {m.touchdown.slope.toFixed(1)}°.</p>
          )}
          <p className="af-next"><b>Next time</b> {limits(loss.next, m.rules)}</p>
        </>
      ) : (
        <>
          <p>{moon
            ? `You walked ${Math.round(s?.walker.walked ?? 0)} m and drove ${Math.round(s?.rover.odometer ?? 0)} m across Mons Mouton, and brought a rock, a core and a photo back to Orion.`
            : `Perseverance drove ${Math.round(s?.rover.odometer ?? 0)} m in Jezero and left a sealed core for a later mission to pick up.`}</p>
          <table>
            <tbody>
              {r.rows.map((row) => (
                <tr key={row.label}><th scope="row">{row.label}</th><td>{row.value}</td><td className="num">{row.points}<i>/{row.max}</i></td></tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row" colSpan={2}>Score</th><td className="num">{r.score}</td></tr></tfoot>
          </table>
        </>
      )}
      <Flown on={m.rules} lost={!!loss} />
      <div className="af-row">
        {loss && engine.retry && <button className="af-go" onClick={() => engine.resume(engine.retry!)}>Retry from {engine.retry.label.toLowerCase()}</button>}
        {engine.mode !== 'free' && <button className={loss && engine.retry ? 'af-quiet' : 'af-go'} onClick={() => engine.start(m.assist)}>Fly it again</button>}
        <button className="af-quiet" onClick={() => engine.title()}>{engine.mode === 'free' ? 'Choose another world' : 'Title'}</button>
        {!loss && <a href="/">All missions</a>}
      </div>
    </section>
  );
}
