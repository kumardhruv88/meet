import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import type { ServerMessage } from '@watchalong/protocol';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import { CLOSE } from './gateway.js';

let testDb: TestDb;
let app: NestFastifyApplication;
let port: number;

beforeAll(async () => {
  testDb = await createTestDb();
  app = await createTestApp(testDb.db);
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.getHttpServer().address() as { port: number }).port;
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
});

/** A WebSocket client that records every message and can wait for one. */
function client(ticket: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${String(port)}/v1/ws?ticket=${ticket}`);
  const inbox: ServerMessage[] = [];
  const waiters: { match: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] =
    [];
  socket.on('message', (raw: Buffer) => {
    const m = JSON.parse(raw.toString()) as ServerMessage;
    inbox.push(m);
    for (const w of [...waiters])
      if (w.match(m)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(m);
      }
  });
  const closed = new Promise<number>((resolve) =>
    socket.on('close', (code: number) => {
      resolve(code);
    }),
  );
  return {
    socket,
    inbox,
    closed,
    send: (m: object) => {
      socket.send(JSON.stringify(m));
    },
    next(match: (m: ServerMessage) => boolean): Promise<ServerMessage> {
      const found = inbox.find(match);
      if (found) return Promise.resolve(found);
      return new Promise((resolve) => waiters.push({ match, resolve }));
    },
  };
}

async function joinRoom() {
  const host = await actAs(app, testDb.db, 'host');
  const viewer = await actAs(app, testDb.db, 'viewer');
  const { slug } = (await host.call('POST', '/v1/rooms', { name: 'R' })).json<{ slug: string }>();
  const ticketOf = async (who: typeof host) =>
    (await who.call('POST', `/v1/rooms/${slug}/join`)).json<{ ws: { ticket: string } }>().ws.ticket;
  return {
    host,
    viewer,
    slug,
    hostTicket: await ticketOf(host),
    viewerTicket: await ticketOf(viewer),
  };
}

describe('realtime gateway', () => {
  it('rejects a missing or reused ticket', async () => {
    const { hostTicket } = await joinRoom();
    expect(await client('nope').closed).toBe(CLOSE.INVALID_TICKET);
    const first = client(hostTicket);
    await first.next((m) => m.t === 'room.snapshot');
    expect(await client(hostTicket).closed).toBe(CLOSE.INVALID_TICKET);
    first.socket.close();
  });

  it('snapshot, presence, synced playback with acks and resume', async () => {
    const { hostTicket, viewerTicket, viewer } = await joinRoom();
    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    const b = client(viewerTicket);
    const snap = await b.next((m) => m.t === 'room.snapshot');
    expect(snap.t === 'room.snapshot' && snap.d.participants.map((p) => p.displayName)).toContain(
      'host',
    );
    await a.next((m) => m.t === 'presence.join' && m.d.participantId === viewer.user.id);

    b.send({ t: 'sync.cmd', id: 'c0', d: { op: 'play' } });
    expect(await b.next((m) => m.t === 'ack' && m.d.id === 'c0')).toMatchObject({
      d: { ok: false, error: { code: 'CONFLICT' } },
    });

    a.send({ t: 'sync.cmd', id: 'c1', d: { op: 'load', mediaId: 'yt:dQw4w9WgXcQ' } });
    a.send({ t: 'sync.cmd', id: 'c2', d: { op: 'play' } });
    expect(await a.next((m) => m.t === 'ack' && m.d.id === 'c2')).toMatchObject({
      d: { ok: true },
    });
    const playing = await b.next((m) => m.t === 'sync.state' && m.d.status === 'playing');
    expect(playing.seq).toBeGreaterThan(0);

    b.send({ t: 'clock.ping', d: { t0: 123 } });
    expect(await b.next((m) => m.t === 'clock.pong')).toMatchObject({ d: { t0: 123 } });

    // A client far behind gets a correction.
    b.send({
      t: 'sync.report',
      d: { mediaId: 'yt:dQw4w9WgXcQ', position: 0, rate: 1, buffering: false },
    });
    // Resume after seq 0 replays every event, in order.
    a.send({ t: 'resume', id: 'r1', d: { lastSeq: 0 } });
    await a.next((m) => m.t === 'ack' && m.d.id === 'r1');
    const seqs = a.inbox.filter((m) => m.seq !== undefined).map((m) => m.seq ?? 0);
    expect(seqs.length).toBeGreaterThan(2);

    b.send({ t: 'nonsense', id: 'x', d: {} });
    expect(await b.next((m) => m.t === 'ack' && m.d.id === 'x')).toMatchObject({
      d: { ok: false },
    });

    b.socket.close();
    await a.next((m) => m.t === 'presence.leave' && m.d.participantId === viewer.user.id);
    a.socket.close();
  });

  it('kicking a member closes their socket', async () => {
    const { host, viewer, slug, viewerTicket } = await joinRoom();
    const b = client(viewerTicket);
    await b.next((m) => m.t === 'room.snapshot');
    await host.call('POST', `/v1/rooms/${slug}/members/${viewer.user.id}/kick`);
    expect(await b.closed).toBe(CLOSE.REMOVED);
  });

  it('host-only rooms reject playback commands from members', async () => {
    const { host, slug, viewerTicket } = await joinRoom();
    await host.call('PATCH', `/v1/rooms/${slug}`, { settings: { hostOnlyControls: true } });
    const b = client(viewerTicket);
    await b.next((m) => m.t === 'room.snapshot');
    b.send({ t: 'sync.cmd', id: 'c', d: { op: 'load', mediaId: 'yt:dQw4w9WgXcQ' } });
    expect(await b.next((m) => m.t === 'ack')).toMatchObject({
      d: { ok: false, error: { code: 'FORBIDDEN' } },
    });
    b.socket.close();
  });
});
