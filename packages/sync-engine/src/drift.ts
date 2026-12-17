/**
 * Drift correction policy (docs/05 §6.3), modelled on Syncplay:
 * small drift is ignored, medium drift is corrected by gently changing the
 * playback rate (inaudible with pitch preservation), large drift is fixed with
 * a hard seek. Hysteresis (`settleSec`) stops a client from toggling between
 * corrected and uncorrected around the tolerance edge.
 */

export interface DriftPolicy {
  /** Drift (s) below which nothing is done. */
  readonly toleranceSec: number;
  /** Once a rate correction is running, keep it until drift is below this (s). */
  readonly settleSec: number;
  /** Drift (s) above which a hard seek is used when the player supports rate changes. */
  readonly seekThresholdSec: number;
  /** Drift (s) above which a hard seek is used when the player cannot change rate. */
  readonly seekThresholdNoRateSec: number;
  /** Maximum relative rate change, e.g. 0.08 = ±8 %. */
  readonly maxRateDelta: number;
  /** Rate change per second of drift, before clamping to `maxRateDelta`. */
  readonly rateGain: number;
}

export const DEFAULT_DRIFT_POLICY: DriftPolicy = Object.freeze({
  toleranceSec: 0.15,
  settleSec: 0.05,
  seekThresholdSec: 2,
  seekThresholdNoRateSec: 0.5,
  maxRateDelta: 0.08,
  rateGain: 0.25,
});

export interface DriftInput {
  /** Position (s) the local player reports. */
  readonly localPosition: number;
  /** Position (s) the room state says we should be at. */
  readonly expectedPosition: number;
  /** Room playback rate. Defaults to 1. */
  readonly baseRate?: number;
  /** Whether this player can change `playbackRate`. Defaults to true. */
  readonly supportsRate?: boolean;
  /** Whether a rate correction is currently being applied. Defaults to false. */
  readonly correcting?: boolean;
  /** Time (s) this player takes to complete a seek; seeks aim ahead by this much. */
  readonly seekLatencySec?: number;
}

export type Correction =
  | { readonly kind: 'none'; readonly drift: number }
  | { readonly kind: 'rate'; readonly drift: number; readonly rate: number }
  | { readonly kind: 'seek'; readonly drift: number; readonly position: number };

export function decideCorrection(
  input: DriftInput,
  policy: DriftPolicy = DEFAULT_DRIFT_POLICY,
): Correction {
  const {
    localPosition,
    expectedPosition,
    baseRate = 1,
    supportsRate = true,
    correcting = false,
    seekLatencySec = 0,
  } = input;

  for (const [name, value] of [
    ['localPosition', localPosition],
    ['expectedPosition', expectedPosition],
    ['baseRate', baseRate],
    ['seekLatencySec', seekLatencySec],
  ] as const) {
    if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number`);
  }
  if (baseRate <= 0) throw new RangeError('baseRate must be positive');
  if (seekLatencySec < 0) throw new RangeError('seekLatencySec must not be negative');

  const drift = localPosition - expectedPosition;
  const magnitude = Math.abs(drift);
  const seek = (): Correction => ({
    kind: 'seek',
    drift,
    position: Math.max(0, expectedPosition + seekLatencySec * baseRate),
  });

  if (!supportsRate) {
    return magnitude > policy.seekThresholdNoRateSec ? seek() : { kind: 'none', drift };
  }
  if (magnitude > policy.seekThresholdSec) {
    return seek();
  }

  const threshold = correcting ? policy.settleSec : policy.toleranceSec;
  if (magnitude <= threshold) {
    return { kind: 'none', drift };
  }

  const delta = Math.min(policy.maxRateDelta, magnitude * policy.rateGain);
  // Ahead of the room (positive drift) → slow down; behind → speed up.
  const rate = baseRate * (1 - Math.sign(drift) * delta);
  return { kind: 'rate', drift, rate };
}
