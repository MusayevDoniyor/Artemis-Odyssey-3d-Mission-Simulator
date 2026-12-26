import { FLAG_LIST } from './flagList';

export interface Flag {
  id: string;
  name: string;
  /** Width divided by height. */
  ratio: number;
  /** What to write on a rocket, if not the name. */
  short?: string;
}
export const FLAGS: Flag[] = FLAG_LIST.map(([id, name, ratio, short]) => ({ id, name, ratio, short }));
const known = new Map(FLAGS.map((f) => [f.id, f]));
export const flagOf = (id: string): Flag | undefined => known.get(id);
export const flagFile = (id: string) => `/assets/flags/${id}.webp`;

const pictures = new Map<string, HTMLImageElement>();
/** Fetches the picture of a flag, so that `drawFlag` can use it. Without a connection the rocket flies without its flag. */
export async function loadFlag(id: string): Promise<void> {
  if (!known.has(id) || pictures.has(id)) return;
  const image = new Image();
  image.src = flagFile(id);
  try {
    await image.decode();
    pictures.set(id, image);
  } catch {
    // Tried again the next time the flag is needed.
  }
}
/** Draws a flag into a box, stretched to fill it. */
export function drawFlag(c: CanvasRenderingContext2D, f: Flag, x: number, y: number, w: number, h: number): void {
  const image = pictures.get(f.id);
  if (image) c.drawImage(image, x, y, w, h);
}
