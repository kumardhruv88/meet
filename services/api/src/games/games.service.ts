import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { Db, RoomRole } from '@watchalong/db';
import type { ErrorCode } from '@watchalong/protocol';
import {
  commitSeed,
  gameById,
  newSeed,
  type AnyGame,
  type GameError,
  type GameKind,
  type Outcome,
} from '@watchalong/games';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import type { RoomBus } from '../realtime/room-bus.js';
import { can } from '../rooms/permissions.js';
import type { Metrics } from '../observability/metrics.js';
import { BUS, DB, KV, METRICS } from '../tokens.js';

/** A game lives as long as people might come back to it. */
const TTL_SECONDS = 6 * 3600;
/** Bots think for a moment so humans can follow what happened. */
export const BOT_DELAY_MS = 900;
const MAX_BOTS = 5;

export interface Seat {
  id: string;
  name: string;
  bot: boolean;
}

export interface GameRecord {
  id: string;
  roomId: string;
  kind: GameKind;
  status: 'lobby' | 'playing' | 'over';
  hostId: string;
  options: Record<string, unknown>;
  seats: Seat[];
  state: unknown;
  seed: string | null;
  /** SHA-256 of the seed, published when the game starts (commit-reveal). */
  commitment: string | null;
  version: number;
  deadline: number | null;
  outcome: Outcome | null;
  createdAt: number;
}

export interface GameSnapshot {
  id: string;
  kind: GameKind;
  name: string;
  status: GameRecord['status'];
  hostId: string;
  options: Record<string, unknown>;
  seats: Seat[];
  minPlayers: number;
  maxPlayers: number;
  version: number;
  commitment: string | null;
  seed: string | null;
  deadline: number | null;
  turnMs: number;
  waitingOn: string[];
  outcome: Outcome | null;
  /** The caller's seat, or null for spectators. */
  you: number | null;
  view: unknown;
}

interface Actor {
  userId: string;
  roomId: string;
  role: RoomRole;
}

const ERROR_CODES: Record<GameError['code'], ErrorCode> = {
  NOT_A_PLAYER: 'FORBIDDEN',
  NOT_YOUR_TURN: 'CONFLICT',
  ILLEGAL_MOVE: 'VALIDATION_FAILED',
  GAME_OVER: 'CONFLICT',
};

const key = (roomId: string) => `game:room:${roomId}`;

/**
 * Hosts one table game per room (docs/10). Engines are pure; this service
 * keeps the state in the KV store, serializes moves with the room lock,
 * sends each player only their own view, and acts for bots and for players
 * whose turn timer runs out.
 */
@Injectable()
export class GamesService implements OnModuleDestroy {
  private readonly logger = new Logger('Games');
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(METRICS) private readonly metrics: Metrics,
  ) {}

  onModuleDestroy(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  async get(userId: string, slug: string): Promise<GameSnapshot | null> {
    const actor = await this.actor(userId, slug);
    const record = await this.load(actor.roomId);
    return record === null ? null : this.snapshot(record, userId);
  }

  async create(userId: string, slug: string, kind: string, options: Record<string, unknown>) {
    const actor = await this.actor(userId, slug);
    const game = gameById(kind);
    if (game === null) fail('VALIDATION_FAILED', 'Unknown game.');
    return this.mutate(actor, async (current) => {
      if (current !== null && current.status !== 'over')
        fail('CONFLICT', 'Finish or end the current game first.');
      return {
        id: randomUUID(),
        roomId: actor.roomId,
        kind: game.id as GameKind,
        status: 'lobby',
        hostId: userId,
        options,
        seats: [{ id: userId, name: await this.nameOf(userId), bot: false }],
        state: null,
        seed: null,
        commitment: null,
        version: 0,
        deadline: null,
        outcome: null,
        createdAt: Date.now(),
      };
    });
  }

  async join(userId: string, slug: string) {
    const actor = await this.actor(userId, slug);
    return this.mutate(actor, async (r) => {
      const record = this.lobby(r);
      if (record.seats.some((s) => s.id === userId)) return record;
      this.roomFor(record);
      return {
        ...record,
        seats: [...record.seats, { id: userId, name: await this.nameOf(userId), bot: false }],
      };
    });
  }

  async leave(userId: string, slug: string) {
    const actor = await this.actor(userId, slug);
    return this.mutate(actor, (r) => {
      const record = this.lobby(r);
      const seats = record.seats.filter((s) => s.id !== userId);
      const humans = seats.filter((s) => !s.bot);
      // The last person out closes the table; otherwise the next person hosts.
      if (humans.length === 0)
        return Promise.resolve({ ...record, seats, status: 'over' as const });
      const hostId = record.hostId === userId ? (humans[0]?.id ?? record.hostId) : record.hostId;
      return Promise.resolve({ ...record, seats, hostId });
    });
  }

  async addBot(userId: string, slug: string) {
    const actor = await this.actor(userId, slug);
    return this.mutate(actor, (r) => {
      const record = this.lobby(r);
      this.requireHost(record, actor);
      this.roomFor(record);
      const bots = record.seats.filter((s) => s.bot).length;
      if (bots >= MAX_BOTS) fail('CONFLICT', 'That is enough bots.');
      const n = bots + 1;
      return Promise.resolve({
        ...record,
        seats: [
          ...record.seats,
          { id: `bot:${randomUUID().slice(0, 8)}`, name: `Bot ${String(n)}`, bot: true },
        ],
      });
    });
  }

  async removeSeat(userId: string, slug: string, seatId: string) {
    const actor = await this.actor(userId, slug);
    return this.mutate(actor, (r) => {
      const record = this.lobby(r);
      this.requireHost(record, actor);
      if (seatId === record.hostId) fail('CONFLICT', 'The host keeps their seat.');
      return Promise.resolve({ ...record, seats: record.seats.filter((s) => s.id !== seatId) });
    });
  }

  async start(userId: string, slug: string) {
    const actor = await this.actor(userId, slug);
    return this.mutate(actor, async (r) => {
      const record = this.lobby(r);
      this.requireHost(record, actor);
      const game = this.engine(record);
      if (record.seats.length < game.minPlayers)
        fail('CONFLICT', `${game.name} needs at least ${String(game.minPlayers)} players.`);
      const seed = newSeed();
      let state: unknown;
      try {
        state = game.setup(
          record.seats.map((s) => s.id),
          seed,
          record.options,
        );
      } catch {
        fail('VALIDATION_FAILED', 'Those options do not work for this game.');
      }
      return {
        ...record,
        status: 'playing',
        state,
        seed,
        commitment: await commitSeed(seed),
        deadline: Date.now() + game.turnMs,
      };
    });
  }

  async move(userId: string, slug: string, move: unknown) {
    const actor = await this.actor(userId, slug);
    return this.mutate(actor, (r) => Promise.resolve(this.play(r, userId, move)));
  }

  async end(userId: string, slug: string) {
    const actor = await this.actor(userId, slug);
    return this.mutate(actor, (r) => {
      if (r === null || r.status === 'over') fail('NOT_FOUND', 'No game is running.');
      if (r.hostId !== userId && !can(actor.role, 'room.update'))
        fail('FORBIDDEN', 'Only the table host or a room host can end the game.');
      return Promise.resolve({ ...r, status: 'over' as const, deadline: null });
    });
  }

  /** Applies a move after the engine accepts it. */
  private play(r: GameRecord | null, player: string, move: unknown): GameRecord {
    if (r?.status !== 'playing') fail('CONFLICT', 'No game is being played.');
    const game = this.engine(r);
    if (
      typeof move !== 'object' ||
      move === null ||
      typeof (move as { type?: unknown }).type !== 'string'
    )
      fail('VALIDATION_FAILED', 'That is not a move.');
    let error: GameError | null;
    let state: unknown = r.state;
    try {
      error = game.validate(r.state, player, move);
      if (error === null) state = game.apply(r.state, player, move);
    } catch {
      // Malformed input that slipped past validation (wrong field types).
      fail('VALIDATION_FAILED', 'That is not a move.');
    }
    if (error !== null) fail(ERROR_CODES[error.code], error.message);
    this.metrics.gameMoves.inc({ game: r.kind, by: player.startsWith('bot:') ? 'bot' : 'player' });
    const outcome = game.isOver(state);
    return {
      ...r,
      state,
      outcome,
      status: outcome === null ? 'playing' : 'over',
      deadline: outcome === null ? Date.now() + game.turnMs : null,
    };
  }

  /** Loads, changes, saves, announces and re-arms the timer, under the room lock. */
  private async mutate(
    actor: Actor,
    change: (current: GameRecord | null) => Promise<GameRecord>,
  ): Promise<GameSnapshot> {
    const record = await this.bus.withLock(actor.roomId, async () => {
      const current = await this.load(actor.roomId);
      const next = await change(current);
      const saved = { ...next, version: next.id === current?.id ? current.version + 1 : 0 };
      await this.save(saved);
      return saved;
    });
    await this.changed(record);
    return this.snapshot(record, actor.userId);
  }

  private async changed(record: GameRecord): Promise<void> {
    await this.bus.broadcast(record.roomId, {
      t: 'game.changed',
      d: { gameId: record.id, version: record.version },
    });
    this.arm(record);
  }

  /** Schedules the next bot move, or the auto-move when the turn timer runs out. */
  private arm(record: GameRecord): void {
    const existing = this.timers.get(record.roomId);
    if (existing !== undefined) clearTimeout(existing);
    this.timers.delete(record.roomId);
    if (record.status !== 'playing') return;
    const game = this.engine(record);
    const waiting = game.waitingOn(record.state)[0];
    if (waiting === undefined) return;
    const bot = record.seats.find((s) => s.id === waiting)?.bot === true;
    const delay = bot ? BOT_DELAY_MS : Math.max(0, (record.deadline ?? Date.now()) - Date.now());
    const timer = setTimeout(() => {
      this.timers.delete(record.roomId);
      void this.act(record.roomId, record.id, record.version, waiting, bot).catch(
        (error: unknown) => {
          this.logger.warn({ err: error }, 'Automatic game move failed');
        },
      );
    }, delay);
    timer.unref();
    this.timers.set(record.roomId, timer);
  }

  private async act(roomId: string, gameId: string, version: number, player: string, bot: boolean) {
    const record = await this.bus.withLock(roomId, async () => {
      const current = await this.load(roomId);
      if (current?.id !== gameId || current.version !== version || current.status !== 'playing')
        return null;
      const game = this.engine(current);
      const move = bot
        ? (game.bot?.(current.state, player) ?? game.onTimeout(current.state, player))
        : game.onTimeout(current.state, player);
      if (move === null) return null;
      const next = { ...this.play(current, player, move), version: current.version + 1 };
      await this.save(next);
      return next;
    });
    if (record !== null) await this.changed(record);
  }

  /** Runs the pending timer now (tests and graceful drains). */
  async flush(roomId: string): Promise<void> {
    const record = await this.load(roomId);
    if (record?.status !== 'playing') return;
    const waiting = this.engine(record).waitingOn(record.state)[0];
    if (waiting === undefined) return;
    const bot = record.seats.find((s) => s.id === waiting)?.bot === true;
    await this.act(roomId, record.id, record.version, waiting, bot);
  }

  private snapshot(record: GameRecord, viewer: string): GameSnapshot {
    const game = this.engine(record);
    const seat = record.seats.findIndex((s) => s.id === viewer);
    const playing = record.state !== null && record.state !== undefined;
    return {
      id: record.id,
      kind: record.kind,
      name: game.name,
      status: record.status,
      hostId: record.hostId,
      options: record.options,
      seats: record.seats,
      minPlayers: game.minPlayers,
      maxPlayers: game.maxPlayers,
      version: record.version,
      commitment: record.commitment,
      // Revealed once nobody can gain from knowing it.
      seed: record.status === 'over' ? record.seed : null,
      deadline: record.status === 'playing' ? record.deadline : null,
      turnMs: game.turnMs,
      waitingOn: playing && record.status === 'playing' ? game.waitingOn(record.state) : [],
      outcome: record.outcome,
      you: seat < 0 ? null : seat,
      view: playing ? game.view(record.state, seat < 0 ? 'spectator' : viewer) : null,
    };
  }

  private lobby(record: GameRecord | null): GameRecord {
    if (record?.status !== 'lobby') fail('CONFLICT', 'There is no open table to change.');
    return record;
  }

  private roomFor(record: GameRecord): void {
    if (record.seats.length >= this.engine(record).maxPlayers)
      fail('CONFLICT', 'The table is full.');
  }

  private requireHost(record: GameRecord, actor: Actor): void {
    if (record.hostId !== actor.userId && !can(actor.role, 'room.update'))
      fail('FORBIDDEN', 'Only the table host can do that.');
  }

  private engine(record: GameRecord): AnyGame {
    const game = gameById(record.kind);
    if (game === null) fail('NOT_FOUND', 'Unknown game.');
    return game;
  }

  private async actor(userId: string, slug: string): Promise<Actor> {
    const room = await this.db.room.findUnique({
      where: { slug },
      select: { id: true, archivedAt: true },
    });
    if (room?.archivedAt !== null) fail('NOT_FOUND', 'Room not found.');
    const member = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    if (member === null || member.banned) fail('FORBIDDEN', 'You are not in this room.');
    return { userId, roomId: room.id, role: member.role };
  }

  private async nameOf(userId: string): Promise<string> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    return user?.displayName ?? 'Player';
  }

  private async load(roomId: string): Promise<GameRecord | null> {
    const raw = await this.kv.get(key(roomId));
    return raw === null ? null : (JSON.parse(raw) as GameRecord);
  }

  private save(record: GameRecord): Promise<void> {
    return this.kv.set(key(record.roomId), JSON.stringify(record), TTL_SECONDS);
  }
}
