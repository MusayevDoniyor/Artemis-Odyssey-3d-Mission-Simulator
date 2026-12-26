import type { Ground } from '../lunar/ground';
import type { Body, LanderState, Vehicle } from '../lunar/lander';
import type { Surface } from './surface';

export type View = 'orbit' | 'brake' | 'land' | 'walk' | 'ride' | 'pad' | 'climb' | 'wreck';
export type Dress = 'ship' | 'capsule' | 'chute' | 'crane';

/** What the scene needs to know about a mission. Every mission that comes down on a world provides it. */
export interface Stage {
  /** An old lander that stands at this place. */
  readonly relic?: { x: number; z: number } | null;
  readonly body: Body;
  readonly site: { ground: Ground };
  readonly vehicle: Vehicle;
  readonly craft: LanderState;
  readonly surface: Surface | null;
  readonly landed: [number, number] | null;
  readonly clearance: number;
  /** Distance to Orion while it is close by. */
  readonly gap: number;
  readonly view: View;
  /** True far above the ground, before the way down begins and after the way up ends. */
  readonly high: boolean;
  readonly orion: boolean;
  /** Landing ring on the ground, or null. */
  readonly ring: [number, number] | null;
  /** The camera follows the ring, not only the craft. */
  readonly guided: boolean;
  readonly wreck: 'crushed' | 'tipped' | null;
  readonly dress: Dress;
}
