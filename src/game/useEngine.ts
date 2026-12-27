import { useEffect, useReducer, useRef, useState } from 'react';

interface Engine {
  scene: { resize(w: number, h: number): void };
  dispose(): void;
}

/** Starts a mission engine on a canvas, after the page has shown its text: building the 3D view keeps the browser busy. */
export function useEngine<E extends Engine>(make: (canvas: HTMLCanvasElement, redraw: () => void) => E, key: string | null) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<E | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let e: E | null = null;
    const watch = new ResizeObserver(() => {
      // It also fires when the page is taken away.
      if (canvas.current) e?.scene.resize(canvas.current.clientWidth, canvas.current.clientHeight);
    });
    const wait = setTimeout(() => {
      e = make(canvas.current!, redraw);
      setEngine(e);
      watch.observe(canvas.current!);
    }, 50);
    return () => {
      clearTimeout(wait);
      watch.disconnect();
      e?.dispose();
    };
  }, [key]);
  return { canvas, engine };
}
