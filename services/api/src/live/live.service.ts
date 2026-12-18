import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import type { Db, StreamDestination } from '@watchalong/db';
import { streamingServiceIn, type ServerPayload } from '@watchalong/protocol';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import type { RoomBus } from '../realtime/room-bus.js';
import type { EgressUpdate, MediaAdmin, StreamQuality } from '../rooms/media-admin.js';
import { can } from '../rooms/permissions.js';
import type { Metrics } from '../observability/metrics.js';
import { BUS, DB, ENV, KV, MEDIA, METRICS } from '../tokens.js';
import { ingestUrl, keyHint, Sealer } from './seal.js';

export const PLATFORMS = ['twitch', 'youtube', 'kick', 'custom'] as const;
export type Platform = (typeof PLATFORMS)[number];
/** Default ingest servers; Kick and custom need the URL from the platform's dashboard. */
export const DEFAULT_INGEST: Partial<Record<Platform, string>> = {
  twitch: 'rtmp://live.twitch.tv/app',
  youtube: 'rtmp://a.rtmp.youtube.com/live2',
};
const PLATFORM_NAMES: Record<Platform, string> = {
  twitch: 'Twitch',
  youtube: 'YouTube',
  kick: 'Kick',
  custom: 'Custom RTMP',
};
export const MAX_DESTINATIONS = 10;
/** One upload, fanned out server-side: a handful of outputs is plenty. */
export const MAX_OUTPUTS = 5;
const TTL_SECONDS = 12 * 3600;

export interface DestinationView {
  id: string;
  platform: Platform;
  name: string;
  url: string;
  keyHint: string;
  enabled: boolean;
  createdAt: number;
}

type DestState = 'starting' | 'live' | 'failed' | 'stopped';
interface LiveOutput {
  id: string;
  platform: Platform;
  name: string;
  /** base URL + key, sealed: needed to add or drop it from the egress. */
  sealed: string;
  state: DestState;
  error?: string;
}
interface LiveSession {
  roomId: string;
  userId: string;
  quality: StreamQuality;
  egressId: string | null;
  outputs: LiveOutput[];
  startedAt: number;
}

export interface LiveView {
  userId: string;
  quality: StreamQuality;
  startedAt: number;
  destinations: {
    id: string;
    platform: Platform;
    name: string;
    state: DestState;
    error?: string;
  }[];
}

const sessionKey = (roomId: string) => `live:room:${roomId}`;
const egressKey = (egressId: string) => `live:egress:${egressId}`;

const view = (d: StreamDestination): DestinationView => ({
  id: d.id,
  platform: d.platform as Platform,
  name: d.name,
  url: d.url,
  keyHint: d.keyHint,
  enabled: d.enabled,
  createdAt: d.createdAt.getTime(),
});

/**
 * Go Live (docs/17): the streamer's screen share is the room stream; with
 * destinations, LiveKit Egress pushes it to RTMP so the streamer uploads once.
 * Stream keys are sealed at rest and only ever leave as part of an ingest URL
 * handed to the SFU.
 */
@Injectable()
export class LiveService {
  private readonly logger = new Logger('Live');
  private readonly sealer: Sealer;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(MEDIA) private readonly media: MediaAdmin,
    @Inject(ENV) env: Env,
    @Inject(METRICS) private readonly metrics: Metrics,
  ) {
    this.sealer = new Sealer(env.STREAM_KEY_SECRET ?? env.LIVEKIT_API_SECRET);
  }

  // ── Destinations ────────────────────────────────────────────────────────

  async destinations(userId: string): Promise<DestinationView[]> {
    const rows = await this.db.streamDestination.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(view);
  }

  async addDestination(
    userId: string,
    input: { platform: Platform; key: string; name?: string | undefined; url?: string | undefined },
  ): Promise<DestinationView> {
    const count = await this.db.streamDestination.count({ where: { userId } });
    if (count >= MAX_DESTINATIONS)
      fail('CONFLICT', `You can save up to ${String(MAX_DESTINATIONS)} destinations.`);
    const url = input.url ?? DEFAULT_INGEST[input.platform];
    if (url === undefined)
      fail('VALIDATION_FAILED', 'Paste the RTMP server URL from your dashboard.');
    const row = await this.db.streamDestination.create({
      data: {
        userId,
        platform: input.platform,
        name: input.name ?? PLATFORM_NAMES[input.platform],
        url,
        keySealed: this.sealer.seal(input.key),
        keyHint: keyHint(input.key),
      },
    });
    return view(row);
  }

  async updateDestination(
    userId: string,
    id: string,
    patch: {
      name?: string | undefined;
      url?: string | undefined;
      key?: string | undefined;
      enabled?: boolean | undefined;
    },
  ): Promise<DestinationView> {
    await this.own(userId, id);
    const row = await this.db.streamDestination.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.url === undefined ? {} : { url: patch.url }),
        ...(patch.enabled === undefined ? {} : { enabled: patch.enabled }),
        ...(patch.key === undefined
          ? {}
          : { keySealed: this.sealer.seal(patch.key), keyHint: keyHint(patch.key) }),
      },
    });
    return view(row);
  }

  async removeDestination(userId: string, id: string): Promise<void> {
    await this.own(userId, id);
    await this.db.streamDestination.delete({ where: { id } });
  }

  // ── Live sessions ───────────────────────────────────────────────────────

  async status(userId: string, slug: string): Promise<LiveView | null> {
    const { roomId } = await this.member(userId, slug);
    const session = await this.load(roomId);
    return session === null ? null : this.liveView(session);
  }

  /**
   * Marks the caller live in the room and, with destinations, starts the
   * egress. `source` is the capture's label (window title or tab); streaming
   * service content is refused for public outputs.
   */
  async start(
    userId: string,
    slug: string,
    input: { destinations: string[]; quality: StreamQuality; source?: string | undefined },
  ): Promise<LiveView> {
    const { roomId, role } = await this.member(userId, slug);
    if (!can(role, 'media.screenShare')) fail('FORBIDDEN', 'You cannot share in this room.');
    const service = streamingServiceIn(input.source);
    if (service !== null && input.destinations.length > 0)
      fail(
        'FORBIDDEN',
        `${service} can't be restreamed. Go Live is for games and your own content.`,
      );

    const current = await this.load(roomId);
    if (current !== null && current.userId !== userId)
      fail('CONFLICT', 'Someone else is live in this room.');
    if (current !== null && current.egressId !== null)
      await this.media.stopStream(current.egressId);

    const rows =
      input.destinations.length === 0
        ? []
        : await this.db.streamDestination.findMany({
            where: { userId, id: { in: input.destinations } },
          });
    if (rows.length !== input.destinations.length) fail('NOT_FOUND', 'Destination not found.');
    const outputs: LiveOutput[] = rows.map((d) => ({
      id: d.id,
      platform: d.platform as Platform,
      name: d.name,
      sealed: this.sealer.seal(ingestUrl(d.url, this.sealer.open(d.keySealed))),
      state: 'starting',
    }));

    let egressId: string | null = null;
    if (outputs.length > 0) {
      try {
        egressId = await this.media.startStream(
          roomId,
          userId,
          outputs.map((o) => this.sealer.open(o.sealed)),
          input.quality,
        );
      } catch (error) {
        this.logger.warn(
          { err: error instanceof Error ? error.message : 'unknown' },
          'Egress start failed',
        );
        fail('UNAVAILABLE', 'Start sharing your game first, then go live.');
      }
      await this.kv.set(egressKey(egressId), roomId, TTL_SECONDS);
      this.metrics.liveStarts.inc({ multistream: outputs.length > 1 ? 'yes' : 'no' });
    }
    const session: LiveSession = {
      roomId,
      userId,
      quality: input.quality,
      egressId,
      outputs,
      startedAt: current?.startedAt ?? Date.now(),
    };
    await this.save(session);
    return this.liveView(session);
  }

  async stop(userId: string, slug: string): Promise<void> {
    const { roomId, role } = await this.member(userId, slug);
    const session = await this.load(roomId);
    if (session === null) return;
    if (session.userId !== userId && !can(role, 'room.update'))
      fail('FORBIDDEN', 'Only the streamer or a host can stop this stream.');
    if (session.egressId !== null) await this.media.stopStream(session.egressId);
    await this.kv.set(sessionKey(roomId), 'null', 60);
    await this.announce({ ...session, outputs: [] }, 'stopped');
  }

  /** Egress webhooks: per-destination state for the streamer's health panel. */
  async onWebhook(body: string, authorization: string | undefined): Promise<boolean> {
    const update = await this.media.receiveWebhook(body, authorization);
    if (update === null) return false;
    const roomId = await this.kv.get(egressKey(update.egressId));
    if (roomId === null) return true;
    const session = await this.load(roomId);
    if (session?.egressId !== update.egressId) return true;
    await this.save(this.applyUpdate(session, update));
    return true;
  }

  private applyUpdate(session: LiveSession, update: EgressUpdate): LiveSession {
    const byUrl = new Map(update.streams.map((s) => [s.url, s]));
    const ended = update.state === 'ended' || update.state === 'failed';
    return {
      ...session,
      egressId: ended ? null : session.egressId,
      outputs: session.outputs.map((o) => {
        const s = byUrl.get(this.sealer.open(o.sealed));
        if (ended)
          return {
            ...o,
            state: update.state === 'failed' || s?.state === 'failed' ? 'failed' : 'stopped',
            ...((s?.error ?? update.error) === undefined
              ? {}
              : { error: (s?.error ?? update.error ?? '').slice(0, 200) }),
          };
        if (s === undefined) return o;
        return {
          ...o,
          state: s.state,
          ...(s.error === undefined ? {} : { error: s.error.slice(0, 200) }),
        };
      }),
    };
  }

  private liveView(session: LiveSession): LiveView {
    return {
      userId: session.userId,
      quality: session.quality,
      startedAt: session.startedAt,
      destinations: session.outputs.map((o) => ({
        id: o.id,
        platform: o.platform,
        name: o.name,
        state: o.state,
        ...(o.error === undefined ? {} : { error: o.error }),
      })),
    };
  }

  private async save(session: LiveSession): Promise<void> {
    await this.kv.set(sessionKey(session.roomId), JSON.stringify(session), TTL_SECONDS);
    await this.announce(session, 'live');
  }

  private async announce(session: LiveSession, state: 'live' | 'stopped'): Promise<void> {
    const d: ServerPayload<'live.status'> = {
      participantId: session.userId,
      state,
      destinations: this.liveView(session).destinations,
    };
    await this.bus.broadcast(session.roomId, { t: 'live.status', d });
  }

  private async load(roomId: string): Promise<LiveSession | null> {
    const raw = await this.kv.get(sessionKey(roomId));
    return raw === null ? null : (JSON.parse(raw) as LiveSession | null);
  }

  private async own(userId: string, id: string): Promise<void> {
    const row = await this.db.streamDestination.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (row?.userId !== userId) fail('NOT_FOUND', 'Destination not found.');
  }

  private async member(userId: string, slug: string) {
    const room = await this.db.room.findUnique({
      where: { slug },
      select: { id: true, archivedAt: true },
    });
    if (room?.archivedAt !== null) fail('NOT_FOUND', 'Room not found.');
    const member = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    if (member === null || member.banned) fail('FORBIDDEN', 'You are not in this room.');
    return { roomId: room.id, role: member.role };
  }
}
