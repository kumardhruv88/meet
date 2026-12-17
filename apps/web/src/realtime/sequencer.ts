/**
 * Puts sequenced room events back in order (docs/07 §4).
 *
 * The server numbers every room event (`seq` 1, 2, 3, …). Events can arrive
 * twice (a resume replays what we may already have) or out of order (two API
 * instances fan out through pub/sub). The sequencer delivers each seq exactly
 * once and strictly in order, holds back anything after a gap, and reports the
 * gap so the client can ask the server to replay it.
 */
export interface Sequenced {
  readonly seq?: number | undefined;
}

export interface PushResult<M> {
  /** Messages to apply now, in order. */
  readonly deliver: M[];
  /** True when events after a missing seq are being held back. */
  readonly gap: boolean;
}

/** Above this many held-back events we stop waiting and resynchronise. */
export const MAX_HELD = 500;

export class Sequencer<M extends Sequenced> {
  #last: number | null = null;
  readonly #held = new Map<number, M>();

  /** The last seq delivered, or null before the first snapshot. */
  get lastSeq(): number | null {
    return this.#last;
  }

  /** Number of events held back behind a gap (or waiting for the first snapshot). */
  get held(): number {
    return this.#held.size;
  }

  /** True when held-back events have outgrown the buffer: resynchronise from a snapshot. */
  get overflowing(): boolean {
    return this.#held.size > MAX_HELD;
  }

  /**
   * Adopts a snapshot taken at `seq`: everything up to it is already reflected
   * in the snapshot, and any held-back events right after it are released.
   */
  reset(seq: number): M[] {
    this.#last = seq;
    for (const s of this.#held.keys()) if (s <= seq) this.#held.delete(s);
    return this.#drain();
  }

  push(message: M): PushResult<M> {
    const seq = message.seq;
    // Unsequenced messages (acks, pongs, corrections) are not room events.
    if (seq === undefined) return { deliver: [message], gap: this.#gap() };
    if (this.#last !== null && seq <= this.#last) return { deliver: [], gap: this.#gap() };
    if (!this.#held.has(seq)) this.#held.set(seq, message);
    return { deliver: this.#drain(), gap: this.#gap() };
  }

  #drain(): M[] {
    const out: M[] = [];
    if (this.#last === null) return out;
    for (let next = this.#held.get(this.#last + 1); next !== undefined;) {
      this.#held.delete(this.#last + 1);
      this.#last += 1;
      out.push(next);
      next = this.#held.get(this.#last + 1);
    }
    return out;
  }

  #gap(): boolean {
    return this.#last !== null && this.#held.size > 0;
  }
}
