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

  it('members reconnect with a fresh ticket and resume; strangers and kicked members cannot', async () => {
    const { host, viewer, slug, hostTicket } = await joinRoom();
    const a = client(hostTicket);
    const first = await a.next((m) => m.t === 'room.snapshot');
    const lastSeq = first.t === 'room.snapshot' ? first.d.seq : -1;
    a.socket.close();
    await a.closed;

    // Something happens while the host is away.
    const b = client(
      (await viewer.call('POST', `/v1/rooms/${slug}/ticket`)).json<{ ticket: string }>().ticket,
    );
    await b.next((m) => m.t === 'room.snapshot');
    b.send({ t: 'sync.cmd', id: 'l', d: { op: 'load', mediaId: 'yt:dQw4w9WgXcQ' } });
    await b.next((m) => m.t === 'ack' && m.d.id === 'l');

    const fresh = await host.call('POST', `/v1/rooms/${slug}/ticket`);
    expect(fresh.statusCode).toBe(200);
    expect(fresh.json<{ url: string }>().url).toMatch(/^ws.*\/v1\/ws$/);
    const again = client(fresh.json<{ ticket: string }>().ticket);
    await again.next((m) => m.t === 'room.snapshot');
    again.send({ t: 'resume', id: 'r', d: { lastSeq } });
    await again.next((m) => m.t === 'ack' && m.d.id === 'r');
    expect(again.inbox.some((m) => m.t === 'sync.state' && (m.seq ?? 0) > lastSeq)).toBe(true);
    again.socket.close();

    const stranger = await actAs(app, testDb.db, 'stranger');
    expect((await stranger.call('POST', `/v1/rooms/${slug}/ticket`)).statusCode).toBe(403);
    await host.call('POST', `/v1/rooms/${slug}/members/${viewer.user.id}/ban`);
    expect((await viewer.call('POST', `/v1/rooms/${slug}/ticket`)).statusCode).toBe(403);
    b.socket.close();
  });

  it('pushes lobby changes so hosts do not have to poll', async () => {
    const host = await actAs(app, testDb.db, 'host');
    const knocker = await actAs(app, testDb.db, 'knocker');
    const { slug } = (await host.call('POST', '/v1/rooms', { name: 'R', access: 'knock' })).json<{
      slug: string;
    }>();
    const a = client(
      (await host.call('POST', `/v1/rooms/${slug}/join`)).json<{ ws: { ticket: string } }>().ws
        .ticket,
    );
    expect(await a.next((m) => m.t === 'room.snapshot')).toMatchObject({
      d: { lobbyPending: 0 },
    });

    // The waiting screen keeps polling join; only the first knock is announced.
    await knocker.call('POST', `/v1/rooms/${slug}/join`);
    await knocker.call('POST', `/v1/rooms/${slug}/join`);
    expect(await a.next((m) => m.t === 'room.lobby')).toMatchObject({ d: { pending: 1 } });

    await host.call('POST', `/v1/rooms/${slug}/requests/${knocker.user.id}/admit`);
    await a.next((m) => m.t === 'room.lobby' && m.d.pending === 0);
    expect(a.inbox.filter((m) => m.t === 'room.lobby')).toHaveLength(2);
    a.socket.close();
  });

  it('presence status is broadcast and acked; bad frames without an id get an error', async () => {
    const { hostTicket, viewerTicket, viewer } = await joinRoom();
    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    const b = client(viewerTicket);
    await b.next((m) => m.t === 'room.snapshot');
    b.send({ t: 'presence.update', id: 'p', d: { status: 'away' } });
    expect(await b.next((m) => m.t === 'ack' && m.d.id === 'p')).toMatchObject({ d: { ok: true } });
    expect(
      await a.next((m) => m.t === 'presence.update' && m.d.participantId === viewer.user.id),
    ).toMatchObject({ d: { status: 'away' } });

    b.socket.send('{nope');
    expect(await b.next((m) => m.t === 'error')).toMatchObject({ d: { code: 'BAD_MESSAGE' } });

    // A resume from a seq the server never reached falls back to a snapshot.
    b.send({ t: 'resume', id: 'r', d: { lastSeq: 10_000 } });
    await b.next((m) => m.t === 'ack' && m.d.id === 'r');
    expect(b.inbox.filter((m) => m.t === 'room.snapshot')).toHaveLength(2);
    a.socket.close();
    b.socket.close();
  });

  it('corrects drift only while playing the same media', async () => {
    const { hostTicket } = await joinRoom();
    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    const report = (position: number, extra: object = {}) => {
      a.send({
        t: 'sync.report',
        d: { mediaId: 'yt:dQw4w9WgXcQ', position, rate: 1, buffering: false, ...extra },
      });
    };
    a.send({ t: 'sync.cmd', id: 'l', d: { op: 'load', mediaId: 'yt:dQw4w9WgXcQ' } });
    await a.next((m) => m.t === 'ack' && m.d.id === 'l');
    report(500); // paused: nothing to correct
    a.send({ t: 'sync.cmd', id: 'p', d: { op: 'play', position: 100 } });
    await a.next((m) => m.t === 'ack' && m.d.id === 'p');
    report(500, { adPlaying: true }); // ads are never corrected
    report(100.4); // a little behind: nudge the rate
    expect(await a.next((m) => m.t === 'sync.correct')).toMatchObject({ d: { kind: 'rate' } });
    report(500); // far off: seek
    expect(await a.next((m) => m.t === 'sync.correct' && m.d.kind === 'seek')).toMatchObject({
      d: { kind: 'seek' },
    });
    expect(a.inbox.filter((m) => m.t === 'sync.correct')).toHaveLength(2);
    a.socket.close();
  });

  it('closes a connection that floods the server', async () => {
    const { hostTicket } = await joinRoom();
    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    for (let i = 0; i < 45; i++) a.send({ t: 'clock.ping', d: { t0: i } });
    expect(await a.next((m) => m.t === 'error')).toMatchObject({ d: { code: 'RATE_LIMITED' } });
    expect(await a.closed).toBe(CLOSE.RATE_LIMITED);
  });

  it('chat: idempotent send under retries, history, edit window, delete, reactions, read state', async () => {
    const { host, viewer, slug, hostTicket, viewerTicket } = await joinRoom();
    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    const b = client(viewerTicket);
    await b.next((m) => m.t === 'room.snapshot');

    // The same client id sent three times (reconnect retries) is stored once.
    for (const id of ['s1', 's2', 's3'])
      b.send({ t: 'chat.send', id, d: { clientId: 'msg-1', text: ' hello ' } });
    await b.next((m) => m.t === 'ack' && m.d.id === 's3');
    b.send({ t: 'chat.send', id: 's4', d: { clientId: 'msg-2', text: 'second', spoiler: true } });
    await b.next((m) => m.t === 'ack' && m.d.id === 's4');
    const first = await a.next((m) => m.t === 'chat.message');
    expect(first).toMatchObject({ d: { text: 'hello', authorName: 'viewer', clientId: 'msg-1' } });
    const firstId = first.t === 'chat.message' ? first.d.id : '';

    const history = (await host.call('GET', `/v1/rooms/${slug}/messages?limit=10`)).json<{
      messages: { text: string }[];
      unread: { count: number };
    }>();
    expect(history.messages.map((m) => m.text)).toEqual(['hello', 'second']);
    expect(history.unread.count).toBe(2);
    expect((await viewer.call('GET', `/v1/rooms/${slug}/messages?limit=500`)).statusCode).toBe(400);

    // Only the author edits, and only within 15 minutes.
    a.send({ t: 'chat.edit', id: 'e1', d: { messageId: firstId, text: 'hijack' } });
    expect(await a.next((m) => m.t === 'ack' && m.d.id === 'e1')).toMatchObject({
      d: { ok: false, error: { code: 'FORBIDDEN' } },
    });
    b.send({ t: 'chat.edit', id: 'e2', d: { messageId: firstId, text: 'hello!' } });
    await b.next((m) => m.t === 'ack' && m.d.id === 'e2');
    expect(await a.next((m) => m.t === 'chat.updated')).toMatchObject({ d: { text: 'hello!' } });
    await testDb.db.message.update({
      where: { id: firstId },
      data: { createdAt: new Date(Date.now() - 16 * 60 * 1000) },
    });
    b.send({ t: 'chat.edit', id: 'e3', d: { messageId: firstId, text: 'late' } });
    expect(await b.next((m) => m.t === 'ack' && m.d.id === 'e3')).toMatchObject({
      d: { ok: false, error: { code: 'CONFLICT' } },
    });

    a.send({ t: 'chat.react', id: 'r1', d: { messageId: firstId, emoji: '🔥', on: true } });
    expect(await b.next((m) => m.t === 'chat.reactions')).toMatchObject({
      d: { reactions: [{ emoji: '🔥', userIds: [host.user.id] }] },
    });

    b.send({ t: 'chat.typing', d: {} });
    b.send({ t: 'chat.typing', d: {} });
    const typing = await a.next((m) => m.t === 'chat.typing');
    expect(typing.seq).toBeUndefined();

    // Hosts may delete anyone's message; it becomes a tombstone.
    a.send({ t: 'chat.delete', id: 'd1', d: { messageId: firstId } });
    await b.next((m) => m.t === 'chat.deleted');
    await host.call('PUT', `/v1/rooms/${slug}/read`, { messageId: firstId });
    const after = (await host.call('GET', `/v1/rooms/${slug}/messages`)).json<{
      messages: { deleted: boolean; text: string }[];
      unread: { count: number };
    }>();
    expect(after.messages[0]).toMatchObject({ deleted: true, text: '' });
    expect(after.unread.count).toBe(1);
    expect(a.inbox.filter((m) => m.t === 'chat.typing')).toHaveLength(1);
    a.socket.close();
    b.socket.close();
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
