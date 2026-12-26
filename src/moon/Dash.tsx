import { Key } from '../game/keys';
import { DEG } from '../sim/artemis2/constants';
import { MODES, STANCES, type DriveMode, type Rover, type RoverSpec } from '../sim/world/rover';
import type { Surface } from '../sim/world/surface';
import type { MoonEngine } from './engine';

const NAMES: Record<DriveMode, string> = { drive: 'Drive', crab: 'Crab', spin: 'Spin', step: 'Crawl' };
const ABOUT: Record<DriveMode, string> = {
  drive: 'Front and rear wheels steer opposite ways', crab: 'All wheels point the same way, to slide sideways', spin: 'Turn on the spot', step: 'Slow, with the best grip on steep ground',
};
/** Turn of the front-left, front-right, rear-left and rear-right wheel in the little pictures. */
const WHEELS: Record<DriveMode, number[]> = { drive: [22, 22, -22, -22], crab: [35, 35, 35, 35], spin: [45, -45, -45, 45], step: [0, 0, 0, 0] };

const point = (k: number, r: number): [number, number] => {
  const a = (0.75 + 1.5 * k) * Math.PI;
  return [100 + Math.cos(a) * r, 100 + Math.sin(a) * r];
};
const arc = (from: number, to: number, r: number) => {
  const [a, b] = [point(from, r), point(to, r)];
  return `M${a[0]} ${a[1]} A${r} ${r} 0 ${to - from > 2 / 3 ? 1 : 0} 1 ${b[0]} ${b[1]}`;
};

function Dial({ r, spec }: { r: Rover; spec: RoverSpec }) {
  // Perseverance is measured in metres per hour.
  const slow = spec.lapse > 1;
  const speed = slow ? (Math.abs(r.v) / spec.lapse) * 3600 : Math.abs(r.v) * 3.6;
  const [max, step] = slow ? [160, 40] : spec.legs ? [12, 3] : [30, 5];
  const rated = (slow ? spec.top * 3600 : spec.top * 3.6) / max;
  const k = Math.min(1, speed / max);
  // The needle leaves the middle free for the number.
  const [[ax, ay], [nx, ny]] = [point(k, 50), point(k, 90)];
  const unit = slow ? 'm/h' : 'km/h';
  return (
    <svg className="am-dial" viewBox="0 0 200 172" role="img" aria-label={`Speed ${speed.toFixed(0)} ${unit}`}>
      <path d={arc(0, 1, 88)} className="rail" />
      <path d={arc(0, rated, 88)} className="rated" />
      {Array.from({ length: max / step + 1 }, (_, i) => {
        const at = (i * step) / max;
        const [[a, b], [c, d], [x, y]] = [point(at, 88), point(at, 78), point(at, 64)];
        return <g key={i}><line x1={a} y1={b} x2={c} y2={d} /><text x={x} y={y + 4}>{i * step}</text></g>;
      })}
      <line className="needle" x1={ax} y1={ay} x2={nx} y2={ny} />
      <text className="big" x="100" y="112">{speed.toFixed(!slow && speed < 9.95 ? 1 : 0)}</text>
      <text x="100" y="134">{unit}</text>
    </svg>
  );
}

/** The rover seen from the side or from behind, standing on ground as steep as the real one. */
function Tilt({ angle, name, back }: { angle: number; name: string; back?: boolean }) {
  const deg = Math.round(angle / DEG);
  return (
    <div className={`am-tilt ${Math.abs(deg) > 20 ? 'alert' : ''}`}>
      <svg viewBox="-30 -22 60 40" aria-hidden="true">
        <g transform={`rotate(${back ? deg : -deg})`}>
          <path d="M-40 9H40V40H-40Z" className="soil" />
          <path d={back ? 'M-9 -7H9V1H-9Z M-13 -1H-9V9H-13Z M9 -1H13V9H9Z' : 'M-15 -5H15V1H-15Z M-15 -13H-12V-5H-15Z'} />
          {!back && [-10, 10].map((x) => <circle key={x} cx={x} cy="4" r="5" />)}
        </g>
      </svg>
      <span>{name}</span><b>{Math.abs(deg)}°</b>
    </div>
  );
}

/** Instruments and switches of the vehicle the player drives. */
export function Dash({ engine, s }: { engine: MoonEngine; s: Surface }) {
  const { rover: r, spec } = s;
  const near = s.nearest;
  return (
    <section className="am-dash" aria-label={`${spec.name} console`}>
      <Dial r={r} spec={spec} />
      <div className="am-gauges">
        <p><b>{spec.name}</b><span>{r.odometer.toFixed(0)} m driven</span></p>
        <div><Tilt angle={r.pitch} name="Climb" /><Tilt angle={r.roll} name="Side" back /></div>
        <div className={`am-tip ${r.lean > 0.7 ? 'alert' : ''}`}><span>Tipping</span><i><u style={{ width: `${Math.min(1, r.lean) * 100}%` }} /></i></div>
        {near && <Signal d={near.d} left={s.finds.filter((f) => !f.done).length} />}
      </div>
      <div className="am-switches">
        <button aria-pressed={r.lights} disabled={!spec.lamps} onClick={() => engine.lights()}><Key of="F" /> Lights</button>
        <button disabled={!spec.raise} onClick={() => engine.stance()} aria-label={`Height: ${r.stance}`}>
          <Key of="C" /> Height
          <span className="am-steps" aria-hidden="true">{STANCES.map((k, i) => <i key={k} className={STANCES.indexOf(r.stance) >= i ? 'on' : ''} />)}</span>
        </button>
      </div>
      <div className="am-modes" role="group" aria-label="Wheels">
        {MODES.map((mode, i) => (
          <button key={mode} title={ABOUT[mode]} aria-pressed={r.mode === mode} onClick={() => engine.setMode(i)}>
            <svg viewBox="0 0 30 30" aria-hidden="true">
              <rect x="11" y="6" width="8" height="18" />
              {WHEELS[mode].map((turn, k) => <rect key={k} x="-2" y="-4" width="4" height="8" transform={`translate(${k % 2 ? 24 : 6} ${k < 2 ? 7 : 23}) rotate(${turn})`} />)}
            </svg>
            <span><Key of={`${i + 1}`} /> {mode === 'step' && spec.legs ? 'Walk' : NAMES[mode]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Scanner: more bars, closer find. */
export function Signal({ d, left }: { d: number; left: number }) {
  const bars = Math.max(1, Math.min(5, Math.ceil(5 * (1 - (d - 10) / 300))));
  return (
    <div className="am-signal" role="img" aria-label={`Scanner: ${bars} of 5. ${left} left to find`}>
      <span>Scanner</span>
      <div>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= bars ? 'on' : ''} style={{ height: 3 + i * 3 }} />)}</div>
      <b>{left} left</b>
    </div>
  );
}
