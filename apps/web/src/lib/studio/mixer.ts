/**
 * Audio mixer maths (docs/17 GL-4): fader positions, meters and channels.
 */

export type ChannelId = 'game' | 'mic' | 'music';

export interface ChannelState {
  /** Fader position 0–1 (perceptual, not linear gain). */
  volume: number;
  muted: boolean;
}

export const DEFAULT_CHANNELS: Record<ChannelId, ChannelState> = {
  game: { volume: 0.8, muted: false },
  mic: { volume: 0.9, muted: false },
  music: { volume: 0.4, muted: false },
};

/** Fader → linear gain on a cubic curve, which sounds even across the travel. */
export const gainFor = (c: ChannelState): number =>
  c.muted ? 0 : Math.max(0, Math.min(1, c.volume)) ** 3;

/** RMS of a time-domain block (−1…1 samples). */
export function rms(samples: Float32Array | readonly number[]): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const v of samples) sum += v * v;
  return Math.sqrt(sum / samples.length);
}

/** Level in dBFS, floored at −60. */
export const dbfs = (level: number): number =>
  level <= 0.001 ? -60 : Math.max(-60, 20 * Math.log10(level));

/** Meter fill 0–1 from dBFS (−60 dB is empty, 0 dB full). */
export const meterFill = (db: number): number => Math.min(1, Math.max(0, (db + 60) / 60));
