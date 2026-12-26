import type * as THREE from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { onSettings, settings, type QualityLevel } from './settings';

/** Pixels drawn per screen pixel, at most and at least; edge smoothing; light effects. */
const LEVELS: Record<QualityLevel, { most: number; least: number; samples: number; extras: boolean }> = {
  auto: { most: 1.75, least: 0.7, samples: 4, extras: true },
  low: { most: 0.8, least: 0.5, samples: 0, extras: false },
  medium: { most: 1.25, least: 1, samples: 2, extras: true },
  high: { most: 2, least: 2, samples: 4, extras: true },
};

/** What a scene has that can be turned down. */
interface Parts {
  composer?: EffectComposer;
  bloom?: UnrealBloomPass;
  sun?: THREE.Light;
}

/** Draws a scene as finely as the player asked for. Auto and Low also step down by themselves when frames come too slowly. */
export class Quality {
  private level: QualityLevel | null = null;
  private slow = 0;
  private kept = 1;
  private readonly off: () => void;

  /** `refit` sizes the scene's buffers again after the pixel ratio changed. */
  constructor(private renderer: THREE.WebGLRenderer, private parts: Parts, private refit: () => void) {
    this.apply();
    this.off = onSettings(this.apply);
  }
  dispose() {
    this.off();
  }
  private apply = () => {
    const { quality } = settings();
    if (quality === this.level) return;
    this.level = quality;
    this.slow = 0;
    const { most, samples, extras } = LEVELS[quality];
    const { bloom, sun } = this.parts;
    // Dense screens need less edge smoothing, and the buffers are the largest use of graphics memory.
    this.smooth(quality === 'auto' && window.devicePixelRatio > 1.2 ? 2 : samples);
    if (bloom) bloom.enabled = extras;
    if (sun) sun.castShadow = extras;
    this.scale(Math.min(window.devicePixelRatio, most));
  };
  private smooth(samples: number) {
    const { composer } = this.parts;
    for (const t of composer ? [composer.renderTarget1, composer.renderTarget2] : []) {
      if (t.samples === samples) continue;
      t.samples = samples;
      t.dispose();
    }
  }
  private scale(ratio: number) {
    this.renderer.setPixelRatio(ratio);
    this.refit();
  }
  /** Full sharpness of the screen while the player takes photos, then back to what the game ran at. */
  sharpen(on: boolean) {
    const now = this.renderer.getPixelRatio();
    if (on) this.kept = now;
    this.scale(on ? Math.max(now, window.devicePixelRatio) : this.kept);
  }
  /** Call before each picture with the seconds since the last one: a new size wipes the canvas, so it must be drawn right after. */
  watch(dt: number) {
    if (this.level === 'medium' || this.level === 'high') return;
    // It takes about three seconds below 40 frames per second, and much less below 25.
    this.slow = Math.min(3, Math.max(0, this.slow + (dt > 0.04 ? 5 * dt : dt > 0.026 ? dt : -dt)));
    if (this.slow < 3) return;
    this.slow = 0;
    const { composer, bloom, sun } = this.parts;
    const ratio = this.renderer.getPixelRatio();
    const { least } = LEVELS[this.level!];
    if (composer && composer.renderTarget1.samples > 2) this.smooth(2);
    else if (ratio > least) this.scale(Math.max(least, ratio * 0.83));
    else if (bloom?.enabled) bloom.enabled = false;
    else if (sun?.castShadow) sun.castShadow = false;
  }
}
