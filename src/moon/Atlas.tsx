import { LevelPicker, limits } from '../game/level';
import { useEffect, useRef, useState } from 'react';
import type { Assist } from '../sim/lunar/mission';
import { GIANTS, type GiantId } from '../sim/world/giants';
import { gravityOf, tripFromEarth, WORLDS, type WorldId } from '../sim/world/worlds';
import { ATLAS, type Site } from './content';
import { Notebook } from './Notebook';
import type { MoonEngine } from './engine';
import { Globe } from './globe';
import { MoonKeys } from './Hud';
import { LOOKS } from './looks';

const IDS = Object.keys(ATLAS) as WorldId[];
const trip = (days: number) => (days < 60 ? `${Math.round(days)} days` : days < 700 ? `${Math.round(days / 30.44)} months` : `${(days / 365.25).toFixed(days < 1500 ? 1 : 0)} years`);
const where = (lat: number, lon: number) => `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'W' : 'E'}`;

/** Free flight starts here: pick a world, then any place on it. */
export function Atlas({ engine, world: first }: { engine: MoonEngine; world: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const globe = useRef<Globe | null>(null);
  const [id, setId] = useState<WorldId>(IDS.find((w) => w === first) ?? 'mars');
  const [at, setAt] = useState<Pick<Site, 'lat' | 'lon' | 'name' | 'relic'>>(ATLAS[id].places[0]);
  const [assist, setAssist] = useState<Assist>('cadet');
  const [night, setNight] = useState(false);
  const world = WORLDS[id];
  const { days, dv } = tripFromEarth(world);

  useEffect(() => {
    const g = new Globe(canvas.current!);
    g.onPick = (lat, lon) => setAt({ lat, lon, name: where(lat, lon) });
    globe.current = g;
    return () => g.dispose();
  }, []);
  useEffect(() => globe.current?.show(LOOKS[id].map), [id]);
  useEffect(() => globe.current?.mark(at.lat, at.lon), [at]);

  const choose = (next: WorldId) => {
    setId(next);
    setAt(ATLAS[next].places[0]);
  };
  return (
    <section className="am-atlas">
      <nav aria-label="Worlds">
        <a className="am-back" href="/">← All missions</a>
        <h1>Free flight</h1>
        {IDS.map((w) => (
          <button key={w} aria-pressed={w === id} onClick={() => choose(w)}>
            <img src={`/assets/planets/thumbs/${w}.png`} alt="" width="40" height="40" />
            <span><b>{WORLDS[w].name}</b>{engine.saved.visited.includes(w) ? 'You have landed here' : `${(gravityOf(WORLDS[w]) / 9.80665).toFixed(2)} of Earth’s gravity`}</span>
          </button>
        ))}
        {(Object.keys(GIANTS) as GiantId[]).map((w) => (
          <a key={w} className="am-giant" href={`?mission=dive&world=${w}`}>
            <img src={`/assets/planets/thumbs/${w}.png`} alt="" width="40" height="40" />
            <span><b>{GIANTS[w].name}</b>{engine.saved.visited.includes(w) ? 'Your probe fell here' : 'No ground to land on'}</span>
          </a>
        ))}
        <a className="am-back" href="?mission=solar">Solar system map</a>
      </nav>
      <div className="am-globe">
        <canvas ref={canvas} aria-label={`Globe of ${world.name}. Click a place to land there.`} />
        <p>Click anywhere to land there. Drag to turn.</p>
      </div>
      <section>
        <h2>{world.name}</h2>
        <p>{ATLAS[id].line}</p>
        <dl>
          <dt>Real trip</dt><dd>{trip(days)}</dd>
          {dv > 0 && <><dt>Speed change</dt><dd>{(dv / 1000).toFixed(1)} km/s</dd></>}
          <dt>Gravity</dt><dd>{gravityOf(world).toFixed(2)} m/s²</dd>
        </dl>
        <p className="af-note">{ATLAS[id].sky}</p>
        <div className="am-places" role="group" aria-label="Known places">
          {ATLAS[id].places.map((p) => (
            <button key={p.name} aria-pressed={p.name === at.name} onClick={() => setAt(p)}><b>{p.name}</b><span>{p.text}{p.relic && engine.saved.notes.includes(p.relic) && '. Seen'}</span></button>
          ))}
        </div>
        <div className="am-pilot" role="group" aria-label="Who lands">
          <button aria-pressed={assist === 'cadet'} onClick={() => setAssist('cadet')}>Computer lands</button>
          <button aria-pressed={assist === 'engineer'} onClick={() => setAssist('engineer')}>I land by hand</button>
        </div>
        <div className="am-pilot" role="group" aria-label="Time of day">
          <button aria-pressed={!night} onClick={() => setNight(false)}>Day</button>
          <button aria-pressed={night} onClick={() => setNight(true)}>Night, with headlights</button>
        </div>
        <LevelPicker fact={(r) => limits('Land under [down] m/s, drifting under [drift] m/s.', r)} />
        <button className="af-go" disabled={!engine.ready} onClick={() => void engine.travel({ world: id, lat: at.lat, lon: at.lon, night }, at.name, assist, at.relic)}>
          {engine.ready ? `Go to ${at.name}` : 'Loading the ship…'}
        </button>
        <Notebook world={id} notes={engine.saved.notes} />
        <details className="af-tools"><summary>Controls</summary><MoonKeys /></details>
        <p className="af-note">Large shapes of the ground are measured from space. Details smaller than a few kilometres are generated. The ship is invented.</p>
      </section>
    </section>
  );
}
