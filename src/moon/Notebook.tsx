import { FINDS } from '../sim/world/expedition';
import { RELICS } from '../sim/world/relics';
import type { WorldId } from '../sim/world/worlds';

const RELIC_LIST = Object.entries(RELICS);

/** What the player has found on this world, kept between visits. */
export function Notebook({ world, notes }: { world: WorldId; notes: string[] }) {
  const finds = FINDS[world].map((text, i) => ({ id: `${world}.${i}`, text }));
  const list = [...finds, ...(world === 'moon' ? RELIC_LIST.map(([id, r]) => ({ id, text: r.text })) : [])];
  const seen = list.filter((n) => notes.includes(n.id));
  return (
    <details className="af-tools am-notes">
      <summary>Notebook: {seen.length} of {list.length}</summary>
      {seen.length ? <ul>{seen.map((n) => <li key={n.id}>{n.text}</li>)}</ul> : <p className="af-note">Empty. Land here and follow the scanner; every find is written down.</p>}
    </details>
  );
}
