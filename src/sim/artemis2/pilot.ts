import { ascentGuide } from './ascent';
import { clamp } from './constants';
import { DROGUE_ALTITUDE, MAIN_ALTITUDE, RECOVERY_RANGE } from './entry';
import { CORRIDOR, Mission, type MissionInput } from './mission';

/** Keys the guidance computer would press during the climb. */
export function climbInput(m: Mission): MissionInput {
  const g = ascentGuide(m.ascent);
  return { turn: clamp((g.pitch - m.ascent.pitch) * 2, -1, 1), throttle: clamp((g.throttle - m.ascent.throttle) * 20, -1, 1), burn: false };
}

/** Roll that brings the landing point to the ship, with the lift up while the load is high. */
export function entryInput(m: Mission): MissionInput {
  const e = m.entry!;
  const turn = e.g > 7.5 ? -1 : clamp((e.predictedRange - RECOVERY_RANGE) / 60_000, -1, 1);
  return { turn: turn * Math.max(1, m.warp / 3), throttle: 0, burn: false };
}

/** A competent scripted crew. Used by tests to prove the mission can be flown with the real controls. */
export function flyPilot(m: Mission, opts: { shelter?: boolean; stopAt?: (m: Mission) => boolean } = {}): void {
  const dt = 1 / 60;
  const idle: MissionInput = { turn: 0, throttle: 0, burn: false };
  m.launch();
  for (let i = 0; i < 400_000 && m.phase !== 'done'; i++) {
    if (opts.stopAt?.(m)) return;
    const input = { ...idle };
    if (m.phase === 'ascent') {
      m.setWarp(4);
      Object.assign(input, climbInput(m));
      if (ascentGuide(m.ascent).cue !== 'none') m.action();
    } else if (m.phase === 'orbit') {
      if (m.plan) {
        if (m.burning) input.burn = m.remainingDeltaV > 0;
        else if ((m.timeToIgnition ?? 0) > 25) m.warpToNext();
        else input.burn = (m.timeToIgnition ?? 1) <= 0;
      } else if (m.warpTarget === null) {
        const s = m.step;
        const home = m.prediction?.home?.perigee;
        const off = home === undefined || home < CORRIDOR.low + 4000 || home > CORRIDOR.high - 4000;
        if (s === 'dropStage' || s === 'dropModule') m.action();
        else if (s === 'entry') m.setWarp(20);
        else if (s === 'storm') {
          if (opts.shelter !== false) m.takeShelter();
          m.warpToNext();
        } else if (s === 'outbound' || s === 'flyby' || (s === 'return' && !off)) m.warpToNext();
        else m.setPlan(m.askHouston());
      }
    } else if (m.entry) {
      const e = m.entry;
      Object.assign(input, entryInput(m));
      if (e.altitude < DROGUE_ALTITUDE && !e.drogue) m.action();
      if (e.altitude < MAIN_ALTITUDE && !e.mains) m.action();
    }
    m.advance(dt, input);
  }
}
