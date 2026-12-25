import { useReducer } from 'react';
import { look } from '../game/look';

export function InvertMouse() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  return <button className="af-quiet" aria-pressed={look.inverted} onClick={() => { look.toggle(); redraw(); }}>{look.inverted ? 'Mouse is inverted' : 'Invert mouse'}</button>;
}
