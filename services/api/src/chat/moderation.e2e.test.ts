import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import type { ServerMessage } from '@watchalong/protocol';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';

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
  let n = 0;
  const next = (match: (m: ServerMessage) => boolean): Promise<ServerMessage> => {
    const found = inbox.find(match);
    if (found) return Promise.resolve(found);
    return new Promise((resolve) => waiters.push({ match, resolve }));
  };
  return {
    socket,
    inbox,
    next,
    /** Sends a chat message and resolves with its ack. */
    async say(text: string, clientId = `c${String(++n)}`) {
      const id = `${clientId}-${String(++n)}`;
      socket.send(JSON.stringify({ t: 'chat.send', id, d: { clientId, text } }));
      return next((m) => m.t === 'ack' && m.d.id === id);
    },
  };
}

async function room(names: string[]) {
  const host = await actAs(app, testDb.db, 'host');
  const { slug } = (await host.call('POST', '/v1/rooms', { name: 'R' })).json<{ slug: string }>();
  const join = async (who: typeof host) =>
    (await who.call('POST', `/v1/rooms/${slug}/join`)).json<{ ws: { ticket: string } }>().ws.ticket;
  const hostWs = client(await join(host));
  await hostWs.next((m) => m.t === 'room.snapshot');
  const others = [];
  for (const name of names) {
    const who = await actAs(app, testDb.db, name);
    const ws = client(await join(who));
    await ws.next((m) => m.t === 'room.snapshot');
    others.push({ ...who, ws });
  }
  return { host, hostWs, slug, others };
}

const rejected = (code: string) => ({ d: { ok: false, error: { code } } });

describe('chat moderation', () => {
  it('slow mode, profanity masking, duplicate and mention limits', async () => {
    const { host, hostWs, slug, others } = await room(['viewer']);
    const viewer = others[0];
    if (viewer === undefined) throw new Error('no viewer');

    await host.call('PATCH', `/v1/rooms/${slug}`, {
      settings: { slowModeSeconds: 30, profanityFilter: true },
    });
    expect(await viewer.ws.next((m) => m.t === 'chat.settings')).toMatchObject({
      d: { slowModeSeconds: 30, profanityFilter: true },
    });

    expect(await viewer.ws.say('what the fuck', 'v1')).toMatchObject({ d: { ok: true } });
    expect(await hostWs.next((m) => m.t === 'chat.message')).toMatchObject({
      d: { text: 'what the f***' },
    });
    expect(await viewer.ws.say('again')).toMatchObject(rejected('RATE_LIMITED'));
    // A retry of the stored message is not a new message.
    expect(await viewer.ws.say('what the fuck', 'v1')).toMatchObject({ d: { ok: true } });

    // Hosts are exempt from slow mode, but not from duplicate suppression.
    expect(await hostWs.say('one')).toMatchObject({ d: { ok: true } });
    expect(await hostWs.say('two')).toMatchObject({ d: { ok: true } });
    expect(await hostWs.say('TWO')).toMatchObject(rejected('RATE_LIMITED'));
    const mentions = Array.from({ length: 11 }, (_, i) => `@user${String(i)}`).join(' ');
    expect(await hostWs.say(mentions)).toMatchObject(rejected('VALIDATION_FAILED'));
    hostWs.socket.close();
    viewer.ws.socket.close();
  });

  it('hosts mute and unmute; members cannot mute hosts', async () => {
    const { host, hostWs, slug, others } = await room(['viewer']);
    const viewer = others[0];
    if (viewer === undefined) throw new Error('no viewer');
    const path = (id: string) => `/v1/rooms/${slug}/members/${id}/chat-mute`;

    expect((await host.call('PUT', path(viewer.user.id), { minutes: 5 })).statusCode).toBe(204);
    expect(await viewer.ws.next((m) => m.t === 'chat.muted')).toMatchObject({
      d: { participantId: viewer.user.id },
    });
    expect(await viewer.ws.say('hello?')).toMatchObject(rejected('FORBIDDEN'));
    expect((await viewer.call('PUT', path(host.user.id), { minutes: 5 })).statusCode).toBe(403);
    expect((await host.call('PUT', path(host.user.id), { minutes: 5 })).statusCode).toBe(403);
    expect((await host.call('PUT', path(viewer.user.id), { minutes: 0 })).statusCode).toBe(400);
    expect(
      (await host.call('PUT', path('0193f1a2-7b3c-7d4e-8f5a-000000000000'), { minutes: 5 }))
        .statusCode,
    ).toBe(404);

    expect((await host.call('PUT', path(viewer.user.id), { minutes: null })).statusCode).toBe(204);
    expect(await viewer.ws.say('back')).toMatchObject({ d: { ok: true } });
    hostWs.socket.close();
    viewer.ws.socket.close();
  });

  it('reports go to a queue, and three reporters mute the author', async () => {
    const { host, hostWs, slug, others } = await room(['troll', 'asha', 'ravi', 'meera']);
    const [troll, ...reporters] = others;
    if (troll === undefined) throw new Error('no troll');
    const trollClientId = 'troll-1';
    await troll.ws.say('buy cheap stuff', trollClientId);
    const sent = await hostWs.next((m) => m.t === 'chat.message');
    const messageId = sent.t === 'chat.message' ? sent.d.id : '';
    const report = (who: { call: typeof host.call }, reason = 'spam') =>
      who.call('POST', `/v1/rooms/${slug}/messages/${messageId}/report`, { reason });

    expect((await report(troll)).statusCode).toBe(400);
    expect((await report(host, 'bogus')).statusCode).toBe(400);
    for (const r of reporters) expect((await report(r)).statusCode).toBe(204);
    expect((await report(reporters[0] ?? host)).statusCode).toBe(204);

    const muted = await troll.ws.next((m) => m.t === 'chat.muted');
    expect(muted).toMatchObject({ d: { participantId: troll.user.id } });
    expect(muted.t === 'chat.muted' && (muted.d.until ?? 0) > Date.now()).toBe(true);
    expect(await troll.ws.say('more spam')).toMatchObject(rejected('FORBIDDEN'));

    expect((await troll.call('GET', `/v1/rooms/${slug}/reports`)).statusCode).toBe(403);
    const queue = (await host.call('GET', `/v1/rooms/${slug}/reports`)).json<{
      reports: { messageId: string; count: number; reasons: string[] }[];
    }>();
    expect(queue.reports).toEqual([
      expect.objectContaining({ messageId, count: 3, reasons: ['spam'] }),
    ]);
    expect((await host.call('DELETE', `/v1/rooms/${slug}/reports/${messageId}`)).statusCode).toBe(
      204,
    );
    expect((await host.call('DELETE', `/v1/rooms/${slug}/reports/${messageId}`)).statusCode).toBe(
      404,
    );
    expect((await troll.call('DELETE', `/v1/rooms/${slug}/reports/${messageId}`)).statusCode).toBe(
      403,
    );

    // Someone else's client id is refused, not treated as a retry of their message.
    expect(await hostWs.say('copycat', trollClientId)).toMatchObject(rejected('CONFLICT'));
    // Reports against hosts never mute them.
    await hostWs.say('host line');
    const hostMsg = await troll.ws.next(
      (m) => m.t === 'chat.message' && m.d.authorId === host.user.id,
    );
    const hostMessageId = hostMsg.t === 'chat.message' ? hostMsg.d.id : '';
    for (const r of reporters)
      await r.call('POST', `/v1/rooms/${slug}/messages/${hostMessageId}/report`, {
        reason: 'hate',
      });
    expect(await hostWs.say('still here')).toMatchObject({ d: { ok: true } });
    for (const ws of [hostWs, troll.ws, ...reporters.map((r) => r.ws)]) ws.socket.close();
  });
});
