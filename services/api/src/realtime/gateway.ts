import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { Db } from '@watchalong/db';
import {
  decodeClientMessage,
  problem,
  type ClientMessage,
  type ProblemDetails,
  type ServerMessage,
} from '@watchalong/protocol';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type {} from '@fastify/websocket';
import type { WebSocket } from 'ws';
import { ChatService } from '../chat/chat.service.js';
import { ProblemException } from '../common/problem.filter.js';
import type { KeyValueStore } from '../kv.js';
import { can } from '../rooms/permissions.js';
import type { Metrics } from '../observability/metrics.js';
import { BUS, DB, KV, METRICS } from '../tokens.js';
import type { BusMessage, RoomBus } from './room-bus.js';
import { SyncService } from './sync.service.js';
import { consumeTicket, type TicketClaims } from './tickets.js';

export const WS_PATH = '/v1/ws';
export const CLOSE = { INVALID_TICKET: 4001, REMOVED: 4003, RATE_LIMITED: 4008 } as const;
const HEARTBEAT_MS = 30_000;
/** Buffering barrier clock (docs/05 §6.4). */
const BARRIER_TICK_MS = 500;
/** Per connection: at most 40 messages per 10 s (clock pings are ~1/s). */
const RATE = { limit: 40, windowMs: 10_000 };
/** Chat writes per connection: 10 per 10 s (docs/09 §3 flood protection). */
const CHAT_RATE = { limit: 10, windowMs: 10_000 };
/** Typing is broadcast at most this often per connection. */
const TYPING_EVERY_MS = 2_000;

interface Connection extends TicketClaims {
  id: string;
  socket: WebSocket;
  alive: boolean;
  windowStart: number;
  windowCount: number;
  chatWindowStart: number;
  chatCount: number;
  lastTypingAt: number;
}

/**
 * WebSocket gateway: authenticates with a ticket, keeps presence, applies
 * playback commands through the room bus (serialized per room) and fans out
 * sequenced events to this instance's sockets.
 */
@Injectable()
export class RealtimeGateway implements OnModuleDestroy {
  private readonly logger = new Logger('Realtime');
  private readonly rooms = new Map<string, Set<Connection>>();
  private readonly unsubscribe: () => void;
  private heartbeat: NodeJS.Timeout | undefined;
  private barrierClock: NodeJS.Timeout | undefined;

  constructor(
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(DB) private readonly db: Db,
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(SyncService) private readonly sync: SyncService,
    @Inject(METRICS) private readonly metrics: Metrics,
  ) {
    this.unsubscribe = bus.onMessage((m) => {
      this.deliver(m);
    });
  }

  /** Registers the WebSocket route; call before the server starts listening. */
  attach(fastify: FastifyInstance): void {
    fastify.get(WS_PATH, { websocket: true }, (socket: WebSocket, request: FastifyRequest) => {
      this.accept(socket, request);
    });
    this.heartbeat = setInterval(() => {
      this.sweep();
    }, HEARTBEAT_MS);
    this.heartbeat.unref();
    this.barrierClock = setInterval(() => {
      const now = Date.now();
      for (const roomId of this.rooms.keys())
        void this.sync.tick(roomId, now).catch(() => undefined);
    }, BARRIER_TICK_MS);
    this.barrierClock.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.heartbeat);
    clearInterval(this.barrierClock);
    this.unsubscribe();
    for (const conns of this.rooms.values())
      for (const c of conns) c.socket.close(1001, 'Server shutting down');
  }

  /** Number of open sockets in a room on this instance (diagnostics, tests). */
  localConnections(roomId: string): number {
    return this.rooms.get(roomId)?.size ?? 0;
  }

  private accept(socket: WebSocket, request: FastifyRequest): void {
    // Queue frames that arrive while the ticket is being checked.
    const pending: string[] = [];
    let conn: Connection | undefined;
    let chain = Promise.resolve();
    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) return;
      const raw = data.toString('utf8');
      if (conn === undefined) pending.push(raw);
      else {
        const ready = conn;
        chain = chain.then(() => this.onFrame(ready, raw));
      }
    });
    socket.on('close', (code: number) => {
      if (conn === undefined) return;
      this.metrics.wsDisconnects.inc({ reason: String(code) });
      void this.disconnect(conn);
    });
    socket.on('pong', () => {
      if (conn !== undefined) conn.alive = true;
    });

    const ticket = (request.query as { ticket?: unknown }).ticket;
    void (async () => {
      const claims = typeof ticket === 'string' ? await consumeTicket(this.kv, ticket) : null;
      const member =
        claims === null
          ? null
          : await this.db.roomMember.findUnique({
              where: { roomId_userId: { roomId: claims.roomId, userId: claims.userId } },
            });
      if (claims === null || member === null || member.banned) {
        socket.close(CLOSE.INVALID_TICKET, 'Invalid or expired ticket');
        return;
      }
      conn = {
        ...claims,
        id: randomUUID(),
        socket,
        alive: true,
        windowStart: Date.now(),
        windowCount: 0,
        chatWindowStart: Date.now(),
        chatCount: 0,
        lastTypingAt: 0,
      };
      let local = this.rooms.get(conn.roomId);
      if (local === undefined) this.rooms.set(conn.roomId, (local = new Set()));
      local.add(conn);
      this.metrics.wsConnections.inc();
      this.metrics.activeRooms.set(this.rooms.size);

      const first = await this.bus.presenceJoin(conn.roomId, conn.userId, conn.displayName);
      await this.sendSnapshot(conn);
      if (first) {
        await this.bus.publish(conn.roomId, {
          t: 'presence.join',
          d: { participantId: conn.userId, displayName: conn.displayName },
        });
      }
      const ready = conn;
      for (const raw of pending.splice(0)) chain = chain.then(() => this.onFrame(ready, raw));
    })().catch((error: unknown) => {
      this.logger.error({ err: error }, 'WebSocket accept failed');
      socket.close(1011, 'Internal error');
    });
  }

  private async onFrame(conn: Connection, raw: string): Promise<void> {
    const now = Date.now();
    if (now - conn.windowStart > RATE.windowMs) {
      conn.windowStart = now;
      conn.windowCount = 0;
    }
    if (++conn.windowCount > RATE.limit) {
      this.send(conn, { t: 'error', d: problem('RATE_LIMITED') });
      conn.socket.close(CLOSE.RATE_LIMITED, 'Too many messages');
      return;
    }

    const decoded = decodeClientMessage(raw);
    if (!decoded.ok) {
      this.reply(conn, decoded.id, decoded.error);
      return;
    }
    this.metrics.wsMessages.inc({ type: decoded.message.t });
    try {
      await this.handle(conn, decoded.message, now);
    } catch (error) {
      if (error instanceof ProblemException) {
        this.reply(conn, decoded.message.id, error.body);
        return;
      }
      this.logger.error({ err: error, t: decoded.message.t }, 'Realtime handler failed');
      this.reply(conn, decoded.message.id, problem('INTERNAL'));
    }
  }

  private async handle(conn: Connection, msg: ClientMessage, now: number): Promise<void> {
    switch (msg.t) {
      case 'clock.ping':
        this.send(conn, { t: 'clock.pong', d: { t0: msg.d.t0, ts: Date.now() } });
        return;

      case 'presence.update':
        await this.bus.presenceStatus(conn.roomId, conn.userId, msg.d.status);
        await this.bus.publish(conn.roomId, {
          t: 'presence.update',
          d: { participantId: conn.userId, status: msg.d.status },
        });
        this.reply(conn, msg.id);
        return;

      case 'sync.cmd': {
        const denied = await this.checkControl(conn);
        if (denied !== null) {
          this.reply(conn, msg.id, denied);
          return;
        }
        const result = await this.sync.command(conn.roomId, msg.d);
        if (!result.ok && result.reason === 'no-media') {
          this.reply(
            conn,
            msg.id,
            problem('CONFLICT', { detail: 'Load something to watch first.' }),
          );
        } else {
          this.reply(conn, msg.id);
        }
        return;
      }

      case 'sync.report': {
        const correction = await this.sync.report(
          { roomId: conn.roomId, userId: conn.userId },
          msg.d,
          now,
        );
        if (correction !== null) this.send(conn, correction);
        return;
      }

      case 'chat.send':
      case 'chat.edit':
      case 'chat.delete':
      case 'chat.react':
      case 'chat.vote': {
        if (!this.allowChat(conn, now)) {
          this.reply(conn, msg.id, problem('RATE_LIMITED', { detail: 'Slow down a little.' }));
          return;
        }
        const actor = { roomId: conn.roomId, userId: conn.userId };
        if (msg.t === 'chat.send') await this.chat.send(actor, msg.d);
        else if (msg.t === 'chat.edit') await this.chat.edit(actor, msg.d);
        else if (msg.t === 'chat.delete') await this.chat.remove(actor, msg.d);
        else if (msg.t === 'chat.react') await this.chat.react(actor, msg.d);
        else await this.chat.vote(actor, msg.d);
        this.reply(conn, msg.id);
        return;
      }

      case 'reaction':
        await this.bus.broadcast(conn.roomId, {
          t: 'reaction',
          d: { participantId: conn.userId, emoji: msg.d.emoji },
        });
        return;

      case 'chat.typing':
        if (now - conn.lastTypingAt < TYPING_EVERY_MS) return;
        conn.lastTypingAt = now;
        await this.bus.broadcast(conn.roomId, {
          t: 'chat.typing',
          d: { participantId: conn.userId, displayName: conn.displayName },
        });
        return;

      case 'resume': {
        const events = await this.bus.replay(conn.roomId, msg.d.lastSeq);
        if (events === null) await this.sendSnapshot(conn);
        else for (const e of events) this.send(conn, e);
        this.reply(conn, msg.id);
        return;
      }
    }
  }

  /** Playback control: everyone by default; host/cohost only when the room says so. */
  private async checkControl(conn: Connection): Promise<ProblemDetails | null> {
    const member = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: conn.roomId, userId: conn.userId } },
      include: { room: { select: { settings: true } } },
    });
    if (member === null || member.banned) return problem('FORBIDDEN');
    const hostOnly =
      (member.room.settings as { hostOnlyControls?: unknown }).hostOnlyControls === true;
    if (hostOnly && !can(member.role, 'room.update')) {
      return problem('FORBIDDEN', { detail: 'Only hosts can control playback in this room.' });
    }
    return null;
  }

  private allowChat(conn: Connection, now: number): boolean {
    if (now - conn.chatWindowStart > CHAT_RATE.windowMs) {
      conn.chatWindowStart = now;
      conn.chatCount = 0;
    }
    return ++conn.chatCount <= CHAT_RATE.limit;
  }

  private async sendSnapshot(conn: Connection): Promise<void> {
    const [seq, playback, participants, lobbyPending] = await Promise.all([
      this.bus.currentSeq(conn.roomId),
      this.bus.getPlayback(conn.roomId),
      this.bus.participants(conn.roomId),
      this.db.roomJoinRequest.count({ where: { roomId: conn.roomId } }),
    ]);
    this.send(conn, {
      t: 'room.snapshot',
      d: { seq, playback, participants: participants.slice(0, 100), lobbyPending },
    });
  }

  private async disconnect(conn: Connection): Promise<void> {
    const local = this.rooms.get(conn.roomId);
    local?.delete(conn);
    if (local?.size === 0) this.rooms.delete(conn.roomId);
    this.metrics.wsConnections.dec();
    this.metrics.activeRooms.set(this.rooms.size);
    try {
      await this.sync.leave({ roomId: conn.roomId, userId: conn.userId });
      if (await this.bus.presenceLeave(conn.roomId, conn.userId)) {
        await this.bus.publish(conn.roomId, {
          t: 'presence.leave',
          d: { participantId: conn.userId },
        });
      }
    } catch (error) {
      this.logger.warn({ err: error }, 'Presence cleanup failed');
    }
  }

  private deliver(m: BusMessage): void {
    const local = this.rooms.get(m.roomId);
    if (local === undefined) return;
    if (m.kind === 'event') {
      // Serialize once per room, not once per socket.
      const frame = JSON.stringify(m.message);
      for (const conn of local) {
        if (conn.socket.readyState === conn.socket.OPEN) conn.socket.send(frame);
      }
      return;
    }
    for (const conn of local) {
      if (conn.userId === m.userId) conn.socket.close(CLOSE.REMOVED, 'Removed from room');
    }
  }

  private sweep(): void {
    for (const conns of this.rooms.values()) {
      for (const conn of conns) {
        if (!conn.alive) {
          conn.socket.terminate();
          continue;
        }
        conn.alive = false;
        conn.socket.ping();
      }
    }
  }

  private reply(conn: Connection, id: string | undefined, error?: ProblemDetails): void {
    if (id === undefined) {
      if (error !== undefined) this.send(conn, { t: 'error', d: error });
      return;
    }
    this.send(conn, {
      t: 'ack',
      d: { id, ok: error === undefined, ...(error === undefined ? {} : { error }) },
    });
  }

  private send(conn: Connection, message: ServerMessage): void {
    if (conn.socket.readyState === conn.socket.OPEN) conn.socket.send(JSON.stringify(message));
  }
}
