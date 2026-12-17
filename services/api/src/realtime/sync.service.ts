import { Inject, Injectable, Logger } from '@nestjs/common';
import { WatchlistsRepository, type Db } from '@watchalong/db';
import type { ClientPayload, ServerMessage } from '@watchalong/protocol';
import {
  barrierStep,
  decideCorrection,
  expectedPosition,
  initialBarrier,
  type BarrierEvent,
  type BarrierState,
  type PlaybackState,
} from '@watchalong/sync-engine';
import type { KeyValueStore } from '../kv.js';
import { settingsOf } from '../rooms/rooms.service.js';
import { BUS, DB, KV } from '../tokens.js';
import { reducePlayback, type ReduceResult, type SyncCommand } from './reducer.js';
import type { RoomBus } from './room-bus.js';

export type SyncBadge = 'synced' | 'drifting' | 'buffering' | 'catching_up';

/** Drift (s) above which a member shows as "drifting". */
const DRIFTING_SEC = 0.5;
const BARRIER_TTL_SECONDS = 60 * 60;
const SETTINGS_TTL_MS = 10_000;

interface Actor {
  roomId: string;
  userId: string;
}

/**
 * Room playback (docs/05 §6): commands through the pure reducer, the buffering
 * barrier and member sync badges. Room state lives in the bus and KV store, so
 * any instance may handle any member; changes are serialized per room.
 */
@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);
  /** Last badge sent per member (this instance's connections). */
  private readonly badges = new Map<string, SyncBadge>();
  private readonly settings = new Map<string, { pauseOnBuffer: boolean; until: number }>();

  constructor(
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(DB) private readonly db: Db,
  ) {}

  /** Applies a playback command (permissions are checked by the caller). */
  command(roomId: string, cmd: SyncCommand, now = Date.now()): Promise<ReduceResult> {
    return this.bus.withLock(roomId, async () => {
      const prev = await this.bus.getPlayback(roomId);
      const next = reducePlayback(prev, cmd, now);
      if (!next.ok) return next;
      // A new command ends any barrier: the room is doing something else now.
      if (cmd.op !== 'play' || next.state.status !== 'playing') await this.resetBarrier(roomId);
      await this.commit(roomId, next.state);
      if (prev !== null && (cmd.op === 'stop' || prev.mediaId !== next.state.mediaId))
        this.saveProgress(roomId, prev, now);
      return next;
    });
  }

  /**
   * The room moved off `prev`: its item on the room watchlist remembers how far
   * the room got (docs/11). Best effort, off the command's critical path.
   */
  private saveProgress(roomId: string, prev: PlaybackState, now: number): void {
    const position = expectedPosition(prev, now);
    if (position < 1) return;
    new WatchlistsRepository(this.db)
      .recordProgress(roomId, prev.mediaId, Math.round(position), false)
      .then(async (changed) => {
        if (changed === 0) return;
        const list = await this.db.watchlist.findUnique({
          where: { roomId },
          select: { id: true },
        });
        if (list !== null)
          await this.bus.broadcast(roomId, { t: 'watchlist.changed', d: { watchlistId: list.id } });
      })
      .catch((error: unknown) => {
        this.logger.warn({ err: error }, 'Saving watchlist progress failed');
      });
  }

  /**
   * A member's periodic report. Returns the correction to send back, if any;
   * updates the barrier and the member's badge on the way.
   */
  async report(
    actor: Actor,
    d: ClientPayload<'sync.report'>,
    now = Date.now(),
  ): Promise<ServerMessage | null> {
    const state = await this.bus.getPlayback(actor.roomId);
    if (state?.mediaId !== d.mediaId) return null;
    const stalled = d.buffering || d.adPlaying;
    const barrier = await this.feedBarrier(
      actor.roomId,
      { type: 'report', memberId: actor.userId, buffering: stalled },
      now,
    );

    const drift = state.status === 'playing' ? d.position - expectedPosition(state, now) : 0;
    const badge: SyncBadge = stalled
      ? barrier.dropped.includes(actor.userId)
        ? 'catching_up'
        : 'buffering'
      : Math.abs(drift) > DRIFTING_SEC
        ? 'drifting'
        : 'synced';
    await this.setBadge(actor, badge);

    if (state.status !== 'playing' || stalled) return null;
    const correction = decideCorrection({
      localPosition: d.position,
      expectedPosition: expectedPosition(state, now),
      baseRate: state.rate,
    });
    if (correction.kind === 'rate')
      return { t: 'sync.correct', d: { kind: 'rate', rate: correction.rate, durationMs: 5_000 } };
    if (correction.kind === 'seek')
      return { t: 'sync.correct', d: { kind: 'seek', position: correction.position } };
    return null;
  }

  /** A member left: they no longer hold up the room. */
  async leave(actor: Actor, now = Date.now()): Promise<void> {
    this.badges.delete(`${actor.roomId}:${actor.userId}`);
    const state = await this.barrierState(actor.roomId);
    if (actor.userId in state.buffering || state.dropped.includes(actor.userId))
      await this.feedBarrier(actor.roomId, { type: 'leave', memberId: actor.userId }, now);
  }

  /** Time passing: enters, drops and releases happen even without new reports. */
  async tick(roomId: string, now = Date.now()): Promise<void> {
    const state = await this.barrierState(roomId);
    if (Object.keys(state.buffering).length > 0 || state.phase === 'holding')
      await this.feedBarrier(roomId, { type: 'tick' }, now);
  }

  // ---- internals ------------------------------------------------------------

  private async feedBarrier(
    roomId: string,
    event: BarrierEvent,
    now: number,
  ): Promise<BarrierState> {
    const current = await this.barrierState(roomId);
    // Fast path: a member who is fine, in a room nobody is waiting on.
    if (
      event.type === 'report' &&
      !event.buffering &&
      current.phase === 'idle' &&
      !(event.memberId in current.buffering) &&
      !current.dropped.includes(event.memberId)
    )
      return current;
    if (!(await this.pauseOnBuffer(roomId))) return current;

    return this.bus.withLock(roomId, async () => {
      const { state, actions } = barrierStep(await this.barrierState(roomId), event, now);
      await this.kv.set(this.barrierKey(roomId), JSON.stringify(state), BARRIER_TTL_SECONDS);
      for (const action of actions) {
        const playback = await this.bus.getPlayback(roomId);
        if (playback === null) continue;
        if (action.kind === 'enter' && playback.status === 'playing') {
          await this.commit(roomId, {
            ...playback,
            status: 'buffering_barrier',
            position: expectedPosition(playback, now),
            at: now,
            seq: playback.seq + 1,
          });
        } else if (action.kind === 'release' && playback.status === 'buffering_barrier') {
          await this.commit(roomId, {
            ...playback,
            status: 'playing',
            at: action.resumeAt,
            seq: playback.seq + 1,
          });
        }
      }
      return state;
    });
  }

  private async commit(roomId: string, state: PlaybackState): Promise<void> {
    await this.bus.setPlayback(roomId, state);
    await this.bus.publish(roomId, { t: 'sync.state', d: state });
  }

  private async resetBarrier(roomId: string): Promise<void> {
    const state = await this.barrierState(roomId);
    if (state.phase === 'holding')
      await this.kv.set(
        this.barrierKey(roomId),
        JSON.stringify({ ...state, phase: 'idle', heldSince: null }),
        BARRIER_TTL_SECONDS,
      );
  }

  private async barrierState(roomId: string): Promise<BarrierState> {
    const raw = await this.kv.get(this.barrierKey(roomId));
    return raw === null ? initialBarrier : (JSON.parse(raw) as BarrierState);
  }

  private barrierKey(roomId: string): string {
    return `sync:barrier:${roomId}`;
  }

  private async setBadge(actor: Actor, badge: SyncBadge): Promise<void> {
    const key = `${actor.roomId}:${actor.userId}`;
    if (this.badges.get(key) === badge) return;
    this.badges.set(key, badge);
    await this.bus.broadcast(actor.roomId, {
      t: 'sync.member',
      d: { participantId: actor.userId, status: badge },
    });
  }

  /** "Pause for buffering" is on unless the host turned it off (cached briefly). */
  private async pauseOnBuffer(roomId: string): Promise<boolean> {
    const cached = this.settings.get(roomId);
    if (cached !== undefined && cached.until > Date.now()) return cached.pauseOnBuffer;
    const room = await this.db.room.findUnique({
      where: { id: roomId },
      select: { settings: true },
    });
    const pauseOnBuffer = room === null ? false : settingsOf(room).pauseOnBuffer !== false;
    this.settings.set(roomId, { pauseOnBuffer, until: Date.now() + SETTINGS_TTL_MS });
    return pauseOnBuffer;
  }
}
