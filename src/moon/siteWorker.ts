import { decodeGlobe, makeSite } from '../sim/world/terrainMaker';
import type { SiteOrder } from './site';

const post = self.postMessage as (message: unknown, transfer?: Transferable[]) => void;

self.onmessage = async (e: MessageEvent<SiteOrder>) => {
  const { world, lat, lon, night } = e.data;
  try {
    const r = await fetch(`/assets/worlds/${world}.bin`);
    if (!r.ok) throw new Error(`${world}: ${r.status}`);
    const bytes = await new Response(r.body!.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
    const made = makeSite(decodeGlobe(new Uint8Array(bytes), world), world, lat, lon, night);
    post(made, made.tiles.flatMap((t) => [t.heights.buffer as ArrayBuffer, t.light.buffer as ArrayBuffer]));
  } catch (error) {
    post({ failed: String(error) });
  }
};
