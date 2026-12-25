import type { Tile } from '../sim/lunar/ground';
import { tiledGround } from '../sim/lunar/ground';
import { decodeTile, type SiteFile } from '../sim/lunar/tiles';
import type { MadeSite } from '../sim/world/terrainMaker';
import type { WorldId } from '../sim/world/worlds';

export interface LandingSite {
  site: { ground: ReturnType<typeof tiledGround>; elevation: number };
  tiles: Tile[];
  file: SiteFile;
}
const assemble = (file: SiteFile, tiles: Tile[]): LandingSite => ({ file, tiles, site: { ground: tiledGround(tiles), elevation: file.elevation } });

/** Loads a measured landing area, for example `/assets/moon/mouton.json`. */
export async function loadSite(url: string): Promise<LandingSite> {
  const dir = url.slice(0, url.lastIndexOf('/') + 1);
  const get = async (name: string) => {
    const r = await fetch(name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  };
  const file = (await (await get(url)).json()) as SiteFile;
  const tiles = await Promise.all(file.levels.map(async (level) => {
    const packed = (await get(dir + level.file)).body!;
    const bytes = await new Response(packed.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
    return decodeTile(new Uint8Array(bytes), file.size, level);
  }));
  return assemble(file, tiles);
}

export interface SiteOrder {
  world: WorldId;
  lat: number;
  lon: number;
  night: boolean;
}
/** Builds a landing area anywhere on a world without stopping the picture. */
export function buildSite(order: SiteOrder): Promise<LandingSite> {
  const worker = new Worker(new URL('./siteWorker.ts', import.meta.url), { type: 'module' });
  return new Promise<LandingSite>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<MadeSite | { failed: string }>) => ('failed' in e.data ? reject(new Error(e.data.failed)) : resolve(assemble(e.data.file, e.data.tiles)));
    worker.onerror = (e) => reject(new Error(e.message));
    worker.postMessage(order);
  }).finally(() => worker.terminate());
}
