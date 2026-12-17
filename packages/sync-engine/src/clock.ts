/**
 * NTP-style clock synchronisation between a client and the room server.
 *
 * The client sends a ping at local time `t0`; the server answers with its own
 * clock reading `serverTime`; the client receives the answer at local time `t1`.
 * Assuming the request and response took equally long, the server clock was
 * `serverTime` at the local midpoint `(t0 + t1) / 2`. The error of that
 * assumption is bounded by `rtt / 2`, so the sample with the lowest round-trip
 * time is the most trustworthy (see docs/05 §6.1).
 */

export interface ClockSample {
  /** Local time (ms) when the ping was sent. */
  readonly t0: number;
  /** Server time (ms) reported in the pong. */
  readonly serverTime: number;
  /** Local time (ms) when the pong arrived. */
  readonly t1: number;
}

export interface ClockEstimate {
  /** Add to a local timestamp to get server time (ms). */
  readonly offset: number;
  /** Round-trip time of the sample (ms). */
  readonly rtt: number;
}

export function estimateFromSample(sample: ClockSample): ClockEstimate {
  const { t0, serverTime, t1 } = sample;
  if (!Number.isFinite(t0) || !Number.isFinite(serverTime) || !Number.isFinite(t1)) {
    throw new RangeError('Clock sample values must be finite numbers');
  }
  if (t1 < t0) {
    throw new RangeError('Clock sample t1 must not be earlier than t0');
  }
  return { offset: serverTime - (t0 + t1) / 2, rtt: t1 - t0 };
}

/**
 * Keeps a sliding window of recent samples and exposes the estimate with the
 * lowest round-trip time. Old samples fall out of the window so the estimate
 * follows clock drift when the client re-samples periodically.
 */
export class ClockSync {
  readonly #windowSize: number;
  #samples: ClockEstimate[] = [];

  constructor(windowSize = 8) {
    if (!Number.isInteger(windowSize) || windowSize < 1) {
      throw new RangeError('windowSize must be a positive integer');
    }
    this.#windowSize = windowSize;
  }

  /** Adds a sample and returns the current best estimate. */
  addSample(sample: ClockSample): ClockEstimate {
    const estimate = estimateFromSample(sample);
    this.#samples.push(estimate);
    if (this.#samples.length > this.#windowSize) {
      this.#samples.shift();
    }
    return this.#best();
  }

  get isSynced(): boolean {
    return this.#samples.length > 0;
  }

  get sampleCount(): number {
    return this.#samples.length;
  }

  /** Best estimate, or `null` before the first sample. */
  get estimate(): ClockEstimate | null {
    return this.isSynced ? this.#best() : null;
  }

  toServerTime(localMs: number): number {
    return localMs + this.#requireEstimate().offset;
  }

  toLocalTime(serverMs: number): number {
    return serverMs - this.#requireEstimate().offset;
  }

  reset(): void {
    this.#samples = [];
  }

  #best(): ClockEstimate {
    let best = this.#samples[0];
    if (best === undefined) {
      throw new Error('No clock samples');
    }
    for (const s of this.#samples) {
      if (s.rtt < best.rtt) best = s;
    }
    return best;
  }

  #requireEstimate(): ClockEstimate {
    if (!this.isSynced) {
      throw new Error('Clock is not synchronised yet; add a sample first');
    }
    return this.#best();
  }
}
