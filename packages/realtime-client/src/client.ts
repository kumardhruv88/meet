import {
  decodeServerMessage,
  encodeClientMessage,
  problem,
  type ClientMessage,
  type ClientPayload,
  type ErrorCode,
  type ProblemDetails,
  type ServerMessage,
} from '@watchalong/protocol';
import { ClockSync } from '@watchalong/sync-engine';
import { Sequencer } from './sequencer.js';
/** Connection lifecycle as the UI shows it. */
export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';
/** Why the connection ended for good. */
export type CloseReason = 'left' | 'removed' | 'forbidden';

/**
 * Typed WebSocket client for the room channel (docs/06 §2, docs/07 §4).
 *
 * - Authenticates with a single-use ticket; every reconnect fetches a new one.
 * - Reconnects with capped, jittered exponential backoff, at once when the
 *   browser comes back online, and never after being removed from the room.
 * - Delivers sequenced room events exactly once and in order, and asks the
 *   server to replay (`resume`) whatever it missed while away or after a gap.
 * - Commands resolve on the server's ack. Commands issued while offline wait in
 *   a bounded queue and are sent once the connection is back; commands that were
 *   sent but not acked when the connection dropped are sent again (same id).
 * - Pings double as clock sync samples and as a dead-connection detector.
 */

/** The subset of the browser WebSocket the client uses (a fake in tests). */
export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

export interface Ticket {
  url: string;
  ticket: string;
}

/** Gateway close codes (services/api realtime gateway). */
export const CLOSE = { INVALID_TICKET: 4001, REMOVED: 4003, RATE_LIMITED: 4008 } as const;

/** Commands the server acknowledges. */
export type AckedEvent =
  | 'presence.update'
  | 'sync.cmd'
  | 'chat.send'
  | 'chat.edit'
  | 'chat.delete'
  | 'chat.react'
  | 'chat.vote';

/** Hints that only matter right now: never queued, never acked. */
export type TransientEvent = 'sync.report' | 'chat.typing' | 'reaction';

/** Server problems, plus the client's own: offline too long, closed, no ack in time. */
export type RealtimeErrorCode = ErrorCode | 'OFFLINE' | 'CLOSED' | 'TIMEOUT';

export class RealtimeError extends Error {
  constructor(
    readonly code: RealtimeErrorCode,
    message: string,
    /** The server's problem, when the server refused the command. */
    readonly problem?: ProblemDetails,
  ) {
    super(message);
    this.name = 'RealtimeError';
  }

  static fromProblem(p: ProblemDetails): RealtimeError {
    return new RealtimeError(p.code, p.detail ?? p.title, p);
  }
}

export interface RealtimeConfig {
  /** First reconnect delay; doubles per attempt up to `maxBackoffMs`. */
  baseBackoffMs: number;
  maxBackoffMs: number;
  /** Clock ping cadence while connected. */
  pingIntervalMs: number;
  /** No message for this long means the connection is dead. */
  deadAfterMs: number;
  ackTimeoutMs: number;
  /** Most commands kept while offline (the server allows 40 messages per 10 s). */
  maxQueue: number;
  /** A queued command older than this is dropped instead of sent late. */
  queueTtlMs: number;
  /** How long to wait for a missing seq before asking for a replay. */
  gapWaitMs: number;
}

export const DEFAULT_CONFIG: RealtimeConfig = {
  baseBackoffMs: 500,
  maxBackoffMs: 15_000,
  pingIntervalMs: 5_000,
  deadAfterMs: 15_000,
  ackTimeoutMs: 10_000,
  maxQueue: 30,
  queueTtlMs: 30_000,
  gapWaitMs: 1_000,
};

export interface RealtimeClientOptions {
  /** Fetches a fresh ticket (`POST /v1/rooms/{slug}/ticket`). */
  getTicket: () => Promise<Ticket>;
  /** The ticket that came with `/join`, used for the first connection. */
  initialTicket?: Ticket | undefined;
  createSocket?: (url: string) => SocketLike;
  /** Fires `online` / `offline` (the window in browsers). */
  network?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null;
  now?: () => number;
  random?: () => number;
  newId?: () => string;
  config?: Partial<RealtimeConfig>;
}

interface Command {
  message: ClientMessage & { id: string };
  queuedAt: number;
  resolve: () => void;
  reject: (error: RealtimeError) => void;
  timer?: ReturnType<typeof setTimeout>;
}

type Listener<T> = (value: T) => void;

export class RealtimeClient {
  readonly clock = new ClockSync();
  readonly #opts: Required<Omit<RealtimeClientOptions, 'initialTicket' | 'config'>>;
  readonly #config: RealtimeConfig;
  #initialTicket: Ticket | undefined;

  readonly #sequencer = new Sequencer<ServerMessage>();
  readonly #messageListeners = new Set<Listener<ServerMessage>>();
  readonly #statusListeners = new Set<Listener<RealtimeStatus>>();

  #status: RealtimeStatus = { status: 'idle', attempt: 0, reason: null };
  #socket: SocketLike | null = null;
  /** Bumped per connection so callbacks from an old socket are ignored. */
  #generation = 0;
  #synced = false;
  #lastHeard = 0;
  #offline = false;
  #resumeId: string | null = null;

  /** Waiting to be sent, oldest first. */
  #queue: Command[] = [];
  /** Sent and waiting for an ack, by id. */
  readonly #inflight = new Map<string, Command>();

  #reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  #pingTimer: ReturnType<typeof setInterval> | undefined;
  #gapTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: RealtimeClientOptions) {
    this.#config = { ...DEFAULT_CONFIG, ...options.config };
    this.#initialTicket = options.initialTicket;
    this.#opts = {
      getTicket: options.getTicket,
      createSocket: options.createSocket ?? ((url) => new WebSocket(url) as unknown as SocketLike),
      network:
        options.network === undefined
          ? typeof window === 'undefined'
            ? null
            : window
          : options.network,
      now: options.now ?? Date.now,
      random: options.random ?? Math.random,
      newId: options.newId ?? (() => crypto.randomUUID()),
    };
  }

  get status(): RealtimeStatus {
    return this.#status;
  }

  /** Last delivered room event sequence (null before the first snapshot). */
  get lastSeq(): number | null {
    return this.#sequencer.lastSeq;
  }

  /** Every server message, room events in seq order. Returns an unsubscribe function. */
  subscribe(listener: Listener<ServerMessage>): () => void {
    this.#messageListeners.add(listener);
    return () => this.#messageListeners.delete(listener);
  }

  onStatus(listener: Listener<RealtimeStatus>): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  start(): void {
    if (this.#status.status !== 'idle') return;
    this.#opts.network?.addEventListener('online', this.#onOnline);
    this.#opts.network?.addEventListener('offline', this.#onOffline);
    void this.#connect();
  }

  /** Leaves for good: closes the socket and fails anything still waiting. */
  close(): void {
    this.#finish('left');
  }

  /**
   * Sends a command and resolves when the server acks it. While disconnected
   * the command waits in the queue and goes out after reconnecting.
   */
  send<T extends AckedEvent>(t: T, d: ClientPayload<T>): Promise<void> {
    if (this.#status.status === 'closed') return Promise.reject(closedError());
    const message = { t, id: this.#opts.newId(), d } as ClientMessage & { id: string };
    try {
      encodeClientMessage(message);
    } catch {
      return Promise.reject(RealtimeError.fromProblem(problem('VALIDATION_FAILED')));
    }
    return new Promise<void>((resolve, reject) => {
      const command: Command = { message, queuedAt: this.#opts.now(), resolve, reject };
      if (this.#synced) this.#transmit(command);
      else this.#enqueue(command);
    });
  }

  /**
   * Fire-and-forget for reports that are only useful right now (drift reports):
   * dropped instead of queued while disconnected. Returns whether it was sent.
   */
  notify<T extends TransientEvent>(t: T, d: ClientPayload<T>): boolean {
    if (!this.#synced) return false;
    this.#write({ t, d } as ClientMessage);
    return true;
  }

  // ---- connection lifecycle ------------------------------------------------

  async #connect(): Promise<void> {
    const generation = ++this.#generation;
    this.#setStatus({
      status: this.#status.attempt === 0 ? 'connecting' : 'reconnecting',
      attempt: this.#status.attempt,
      reason: null,
    });

    let ticket: Ticket;
    try {
      const initial = this.#initialTicket;
      this.#initialTicket = undefined;
      ticket = initial ?? (await this.#opts.getTicket());
    } catch (error) {
      if (generation !== this.#generation) return;
      const status = (error as { status?: unknown }).status;
      // The API says we are no longer allowed in (kicked, banned, room gone).
      if (status === 401 || status === 403 || status === 404) this.#finish('forbidden');
      else this.#scheduleReconnect();
      return;
    }
    if (generation !== this.#generation) return;

    const url = `${ticket.url}?ticket=${encodeURIComponent(ticket.ticket)}`;
    let socket: SocketLike;
    try {
      socket = this.#opts.createSocket(url);
    } catch {
      this.#scheduleReconnect();
      return;
    }
    this.#socket = socket;
    this.#lastHeard = this.#opts.now();

    socket.onopen = () => {
      if (generation !== this.#generation) return;
      this.#lastHeard = this.#opts.now();
      this.#pingTimer = setInterval(() => {
        this.#tick();
      }, this.#config.pingIntervalMs);
    };
    socket.onmessage = (event) => {
      if (generation !== this.#generation || typeof event.data !== 'string') return;
      this.#lastHeard = this.#opts.now();
      const decoded = decodeServerMessage(event.data);
      if (decoded.ok) this.#receive(decoded.message);
    };
    socket.onclose = (event) => {
      if (generation !== this.#generation) return;
      this.#dropped(event.code);
    };
    // An error is always followed by close; nothing to do here.
    socket.onerror = () => undefined;
  }

  /** The socket is gone (closed by the server, the network or our watchdog). */
  #dropped(code: number): void {
    this.#teardownSocket();
    if (code === CLOSE.REMOVED) {
      this.#finish('removed');
      return;
    }
    // Sent but not acked: it may or may not have been applied, so send it again.
    const unacked = [...this.#inflight.values()].sort((a, b) => a.queuedAt - b.queuedAt);
    this.#inflight.clear();
    for (const c of unacked) clearTimeout(c.timer);
    this.#queue = [...unacked, ...this.#queue];
    this.#scheduleReconnect();
  }

  #scheduleReconnect(): void {
    const attempt = this.#status.attempt + 1;
    this.#setStatus({ status: 'reconnecting', attempt, reason: null });
    if (this.#offline) return; // `online` reconnects straight away
    const { baseBackoffMs, maxBackoffMs } = this.#config;
    const ceiling = Math.min(maxBackoffMs, baseBackoffMs * 2 ** (attempt - 1));
    // Equal jitter: at least half the ceiling, so clients spread out but never spin.
    const delay = ceiling / 2 + (this.#opts.random() * ceiling) / 2;
    clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = setTimeout(() => {
      void this.#connect();
    }, delay);
  }

  #teardownSocket(): void {
    const socket = this.#socket;
    this.#socket = null;
    this.#synced = false;
    this.#resumeId = null;
    this.#generation++;
    clearInterval(this.#pingTimer);
    clearTimeout(this.#gapTimer);
    this.#gapTimer = undefined;
    if (socket !== null) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try {
        socket.close(1000);
      } catch {
        // already closing
      }
    }
  }

  #finish(reason: CloseReason): void {
    if (this.#status.status === 'closed') return;
    this.#teardownSocket();
    clearTimeout(this.#reconnectTimer);
    this.#opts.network?.removeEventListener('online', this.#onOnline);
    this.#opts.network?.removeEventListener('offline', this.#onOffline);
    const error = closedError(reason);
    for (const c of [...this.#queue, ...this.#inflight.values()]) {
      clearTimeout(c.timer);
      c.reject(error);
    }
    this.#queue = [];
    this.#inflight.clear();
    this.#setStatus({ status: 'closed', attempt: this.#status.attempt, reason });
  }

  readonly #onOffline = () => {
    this.#offline = true;
    // Do not wait for the watchdog: the connection cannot survive this.
    if (this.#socket !== null) this.#dropped(1006);
    else clearTimeout(this.#reconnectTimer);
  };

  readonly #onOnline = () => {
    this.#offline = false;
    if (this.#status.status !== 'reconnecting' || this.#socket !== null) return;
    clearTimeout(this.#reconnectTimer);
    void this.#connect();
  };

  /** Periodic: detect a dead connection, otherwise sample the clock. */
  #tick(): void {
    if (this.#opts.now() - this.#lastHeard > this.#config.deadAfterMs) {
      this.#dropped(1006);
      return;
    }
    this.#write({ t: 'clock.ping', d: { t0: this.#opts.now() } });
  }

  // ---- incoming ------------------------------------------------------------

  #receive(message: ServerMessage): void {
    switch (message.t) {
      case 'ack':
        this.#acked(message.d.id, message.d.ok, message.d.error);
        return;
      case 'clock.pong':
        this.clock.addSample({ t0: message.d.t0, serverTime: message.d.ts, t1: this.#opts.now() });
        this.#emit(message);
        return;
      case 'room.snapshot':
        this.#snapshot(message);
        return;
      default:
        this.#ordered(message);
    }
  }

  #snapshot(message: Extract<ServerMessage, { t: 'room.snapshot' }>): void {
    const seq = message.d.seq;
    const last = this.#sequencer.lastSeq;
    this.#emit(message);
    if (this.#synced) {
      // A snapshot instead of a replay (the gap was too old): start over from it.
      this.#resumeId = null;
      this.#deliver(this.#sequencer.reset(seq));
      return;
    }

    // First message of a new connection.
    if (last === null || last > seq) this.#deliver(this.#sequencer.reset(seq));
    else if (last < seq) this.#resume(last);
    this.#synced = true;
    this.#setStatus({ status: 'open', attempt: 0, reason: null });
    this.#write({ t: 'clock.ping', d: { t0: this.#opts.now() } });
    this.#flush();
    this.#checkGap();
  }

  #ordered(message: ServerMessage): void {
    const { deliver } = this.#sequencer.push(message);
    this.#deliver(deliver);
    if (this.#synced) this.#checkGap();
  }

  #checkGap(): void {
    const sequencer = this.#sequencer;
    const last = sequencer.lastSeq;
    if (last === null || sequencer.held === 0 || this.#resumeId !== null) {
      if (sequencer.held === 0) {
        clearTimeout(this.#gapTimer);
        this.#gapTimer = undefined;
      }
      return;
    }
    if (sequencer.overflowing) {
      this.#resume(last);
      return;
    }
    // Out-of-order delivery usually fills itself within milliseconds.
    this.#gapTimer ??= setTimeout(() => {
      this.#gapTimer = undefined;
      const now = this.#sequencer.lastSeq;
      if (this.#synced && now !== null && this.#sequencer.held > 0 && this.#resumeId === null)
        this.#resume(now);
    }, this.#config.gapWaitMs);
  }

  #resume(lastSeq: number): void {
    const id = this.#opts.newId();
    this.#resumeId = id;
    clearTimeout(this.#gapTimer);
    this.#gapTimer = undefined;
    this.#write({ t: 'resume', id, d: { lastSeq } });
  }

  #acked(id: string, ok: boolean, error: ProblemDetails | undefined): void {
    if (id === this.#resumeId) {
      this.#resumeId = null;
      this.#checkGap();
      return;
    }
    const command = this.#inflight.get(id);
    if (command === undefined) return;
    this.#inflight.delete(id);
    clearTimeout(command.timer);
    if (ok) command.resolve();
    else command.reject(RealtimeError.fromProblem(error ?? problem('INTERNAL')));
  }

  #deliver(messages: ServerMessage[]): void {
    for (const m of messages) this.#emit(m);
  }

  #emit(message: ServerMessage): void {
    for (const listener of this.#messageListeners) listener(message);
  }

  // ---- outgoing ------------------------------------------------------------

  #enqueue(command: Command): void {
    this.#queue.push(command);
    while (this.#queue.length > this.#config.maxQueue) {
      this.#queue.shift()?.reject(new RealtimeError('OFFLINE', 'Too many actions while offline.'));
    }
  }

  #flush(): void {
    const now = this.#opts.now();
    const queue = this.#queue;
    this.#queue = [];
    for (const command of queue) {
      if (now - command.queuedAt > this.#config.queueTtlMs) {
        command.reject(new RealtimeError('OFFLINE', 'You were offline; that action was not sent.'));
      } else {
        this.#transmit(command);
      }
    }
  }

  #transmit(command: Command): void {
    this.#inflight.set(command.message.id, command);
    command.timer = setTimeout(() => {
      if (this.#inflight.delete(command.message.id))
        command.reject(new RealtimeError('TIMEOUT', 'The server did not answer in time.'));
    }, this.#config.ackTimeoutMs);
    this.#write(command.message);
  }

  #write(message: ClientMessage): void {
    try {
      this.#socket?.send(JSON.stringify(message));
    } catch {
      // The close handler takes it from here.
    }
  }

  #setStatus(next: RealtimeStatus): void {
    const prev = this.#status;
    if (
      prev.status === next.status &&
      prev.attempt === next.attempt &&
      prev.reason === next.reason
    ) {
      return;
    }
    this.#status = next;
    for (const listener of this.#statusListeners) listener(next);
  }
}

export interface RealtimeStatus {
  status: ConnectionStatus;
  /** Reconnect attempts since the connection was last open. */
  attempt: number;
  reason: CloseReason | null;
}

const closedError = (reason: CloseReason = 'left') =>
  new RealtimeError('CLOSED', `The room connection closed (${reason}).`);
