/**
 * A core drill one metre long, like TRIDENT: it cuts in short bites and must cool in between,
 * or the ice it is after turns to vapour. Time runs about 60 times faster than life here.
 */
import { clamp } from '../artemis2/constants';

export interface Layer {
  /** Bottom of the layer, cm. */
  to: number;
  name: string;
  hardness: number;
  color: string;
}
export const MOON_LAYERS: Layer[] = [
  { to: 15, name: 'Loose dust', hardness: 0.35, color: '#b9b4a8' },
  { to: 50, name: 'Packed soil', hardness: 0.6, color: '#8d887e' },
  { to: 75, name: 'Broken rock', hardness: 1, color: '#6a665f' },
  { to: 100, name: 'Icy soil', hardness: 0.8, color: '#8fb4c9' },
];
export const MARS_LAYERS: Layer[] = [
  { to: 2, name: 'Red dust', hardness: 0.3, color: '#c4673a' },
  { to: 4.5, name: 'Mudstone', hardness: 0.6, color: '#a4714c' },
  { to: 6, name: 'Fine clay', hardness: 0.75, color: '#86766a' },
];
export interface Drill {
  depth: number;
  target: number;
  /** Degrees Celsius. */
  temp: number;
  cold: number;
  running: boolean;
  /** Seconds spent too hot. */
  cooked: number;
  auto: boolean;
}
export const HOT = -30;

export const startDrill = (layers: Layer[], cold: number, auto: boolean): Drill =>
  ({ depth: 0, target: layers[layers.length - 1].to, temp: cold, cold, running: false, cooked: 0, auto });
export const layerAt = (layers: Layer[], depth: number): Layer => layers.find((l) => depth < l.to) ?? layers[layers.length - 1];
/** How much of the sample survived, 0 to 1. */
export const coreQuality = (d: Drill): number => clamp(1 - d.cooked / 5, 0, 1);

export function stepDrill(d: Drill, layers: Layer[], h: number): boolean {
  const span = HOT - d.cold;
  if (d.auto) d.running = d.running ? d.temp < HOT - span * 0.12 : d.temp < d.cold + span * 0.45;
  const { hardness } = layerAt(layers, d.depth);
  if (d.running) {
    d.depth = Math.min(d.target, d.depth + ((d.target * 0.115) / (0.4 + hardness)) * h);
    d.temp += span * (0.14 + 0.3 * hardness) * h;
  } else d.temp += (d.cold - d.temp) * (1 - Math.exp(-0.55 * h));
  if (d.temp > HOT) d.cooked += h;
  return d.depth >= d.target;
}
