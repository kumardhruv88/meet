import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import type { ServerMessage } from '@watchalong/protocol';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { memoryStore } from '../kv.js';
import { memoryStorage } from '../storage/storage.js';
import { createTestApp, testEnv } from '../test/app.js';
import { actAs } from '../test/session.js';
import { IMAGE_MAX_BYTES } from './images.js';
import { ChatService } from './chat.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;
let port: number;
const storage = memoryStorage('http://localhost:4000/v1/files');
const kv = memoryStore();

const tenorFetch = (url: string | URL | Request) => {
  const href = url instanceof Request ? url.url : url.toString();
  const results = href.includes('ids=42')
    ? [
        {
          id: '42',
          media_formats: {
            gif: { url: 'https://media.tenor.com/42.gif', dims: [220, 124] },
            tinygif: { url: 'https://media.tenor.com/42-s.gif', dims: [110, 62] },
          },
        },
      ]
    : [];
  return Promise.resolve(new Response(JSON.stringify({ results })));
};

beforeAll(async () => {
  testDb = await createTestDb();
  app = await createTestApp(
    testDb.db,
    [],
    { ...testEnv, TENOR_API_KEY: 'test-key' },
    { storage, kv, fetch: tenorFetch },
  );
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

function multipart(body: Buffer, type: string, filename = 'photo') {
  const boundary = '----watchalong-test';
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    body,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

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
  return {
    socket,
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

async function setup() {
  const host = await actAs(app, testDb.db, 'host');
  const viewer = await actAs(app, testDb.db, 'viewer');
  const { slug } = (await host.call('POST', '/v1/rooms', { name: 'R' })).json<{ slug: string }>();
  const ticketOf = async (who: typeof host) =>
    (await who.call('POST', `/v1/rooms/${slug}/join`)).json<{ ws: { ticket: string } }>().ws.ticket;
  const hostTicket = await ticketOf(host);
  await ticketOf(viewer);
  const fastify = app.getHttpAdapter().getInstance();
  const upload = async (who: typeof host, body: Buffer, type: string) => {
    const form = multipart(body, type);
    return fastify.inject({
      method: 'POST',
      url: `/v1/rooms/${slug}/attachments`,
      payload: form.payload,
      headers: { ...form.headers, authorization: `Bearer ${who.token}` },
    });
  };
  return { host, viewer, slug, hostTicket, upload, fastify };
}

describe('rich chat', () => {
  it('uploads images (re-encoded, size and type limited) and sends them', async () => {
    const { host, viewer, slug, hostTicket, upload, fastify } = await setup();
    const png = await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#123456' },
    })
      .png()
      .toBuffer();

    expect((await upload(host, Buffer.from('<svg/>'), 'image/svg+xml')).statusCode).toBe(400);
    expect((await upload(host, Buffer.from('not really'), 'image/png')).statusCode).toBe(400);
    expect((await upload(host, Buffer.alloc(IMAGE_MAX_BYTES + 1, 1), 'image/png')).statusCode).toBe(
      413,
    );
    expect(
      (await host.call('POST', `/v1/rooms/${slug}/attachments`, { file: 'x' })).statusCode,
    ).toBe(400);

    const res = await upload(host, png, 'image/png');
    expect(res.statusCode).toBe(201);
    const image = res.json<{ id: string; url: string; width: number; mime: string }>();
    expect(image).toMatchObject({ width: 64, mime: 'image/webp' });

    const file = await fastify.inject({ method: 'GET', url: new URL(image.url).pathname });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/webp');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(
      (await fastify.inject({ method: 'GET', url: '/v1/files/../../etc/passwd' })).statusCode,
    ).toBe(404);
    expect(
      (await fastify.inject({ method: 'GET', url: '/v1/files/rooms/x/nope.webp' })).statusCode,
    ).toBe(404);

    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    // Someone else's upload cannot be attached.
    const other = (await upload(viewer, png, 'image/png')).json<{ id: string }>();
    a.send({ t: 'chat.send', id: 'x', d: { clientId: 'c0', attachmentIds: [other.id] } });
    expect(await a.next((m) => m.t === 'ack' && m.d.id === 'x')).toMatchObject({
      d: { ok: false, error: { code: 'NOT_FOUND' } },
    });

    a.send({ t: 'chat.send', id: 's', d: { clientId: 'c1', attachmentIds: [image.id] } });
    const sent = await a.next((m) => m.t === 'chat.message');
    expect(sent).toMatchObject({ d: { text: '', attachments: [{ id: image.id, height: 48 }] } });
    expect(storage.keys().length).toBe(4);

    // Deleting the message deletes its files; the unsent upload is swept a day later.
    const id = sent.t === 'chat.message' ? sent.d.id : '';
    a.send({ t: 'chat.delete', id: 'd', d: { messageId: id } });
    await a.next((m) => m.t === 'chat.deleted');
    await a.next((m) => m.t === 'ack' && m.d.id === 'd');
    expect(storage.keys().length).toBe(2);
    const chat = app.get(ChatService);
    expect(await chat.sweepUploads()).toBe(0);
    expect(await chat.sweepUploads(new Date(Date.now() + 25 * 60 * 60 * 1000))).toBe(1);
    expect(storage.keys()).toEqual([]);
    a.socket.close();
  });

  it('GIFs come from the proxy by id; polls take one vote per member', async () => {
    const { host, slug, hostTicket } = await setup();
    expect((await host.call('GET', `/v1/rooms/${slug}/gifs?q=cats`)).json()).toEqual({
      results: [],
      next: null,
    });

    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    a.send({ t: 'chat.send', id: 'g0', d: { clientId: 'g0', gifId: '7' } });
    expect(await a.next((m) => m.t === 'ack' && m.d.id === 'g0')).toMatchObject({
      d: { ok: false, error: { code: 'NOT_FOUND' } },
    });
    a.send({ t: 'chat.send', id: 'g1', d: { clientId: 'g1', gifId: '42' } });
    expect(await a.next((m) => m.t === 'chat.message')).toMatchObject({
      d: { kind: 'gif', gif: { id: '42', url: 'https://media.tenor.com/42.gif', width: 220 } },
    });

    a.send({
      t: 'chat.send',
      id: 'p1',
      d: { clientId: 'p1', poll: { question: 'Next movie?', options: ['Dune', 'Heat'] } },
    });
    const poll = await a.next((m) => m.t === 'chat.message' && m.d.kind === 'poll');
    const pollId = poll.t === 'chat.message' ? poll.d.id : '';
    a.send({ t: 'chat.vote', id: 'v1', d: { messageId: pollId, option: 1 } });
    expect(await a.next((m) => m.t === 'chat.poll')).toMatchObject({
      d: { poll: { options: [{ voterIds: [] }, { voterIds: [host.user.id] }] } },
    });
    a.send({ t: 'chat.vote', id: 'v2', d: { messageId: pollId, option: 5 } });
    expect(await a.next((m) => m.t === 'ack' && m.d.id === 'v2')).toMatchObject({
      d: { ok: false, error: { code: 'VALIDATION_FAILED' } },
    });
    a.send({ t: 'chat.vote', id: 'v3', d: { messageId: pollId, option: null } });
    await a.next((m) => m.t === 'ack' && m.d.id === 'v3');
    const history = (await host.call('GET', `/v1/rooms/${slug}/messages`)).json<{
      messages: { kind: string; poll: { options: { voterIds: string[] }[] } | null }[];
    }>();
    expect(history.messages.find((m) => m.kind === 'poll')?.poll?.options[1]?.voterIds).toEqual([]);
    a.socket.close();
  });

  it('adds link previews after sending (not inside spoilers); closed polls refuse votes', async () => {
    const { host, slug, hostTicket } = await setup();
    const preview = {
      url: 'https://films.example/dune',
      title: 'Dune',
      description: null,
      image: null,
      siteName: null,
    };
    await kv.set('unfurl:https://films.example/dune', JSON.stringify(preview), 60);
    const a = client(hostTicket);
    await a.next((m) => m.t === 'room.snapshot');
    a.send({
      t: 'chat.send',
      id: 's0',
      d: { clientId: 'l0', text: '||https://films.example/dune||' },
    });
    await a.next((m) => m.t === 'ack' && m.d.id === 's0');
    a.send({
      t: 'chat.send',
      id: 's1',
      d: { clientId: 'l1', text: 'watch https://films.example/dune!' },
    });
    expect(await a.next((m) => m.t === 'chat.preview')).toMatchObject({ d: { preview } });
    const history = (await host.call('GET', `/v1/rooms/${slug}/messages`)).json<{
      messages: { preview: unknown }[];
    }>();
    expect(history.messages.map((m) => m.preview)).toEqual([null, preview]);

    a.send({
      t: 'chat.send',
      id: 'p',
      d: { clientId: 'p', poll: { question: 'Q', options: ['a', 'b'] } },
    });
    const poll = await a.next((m) => m.t === 'chat.message' && m.d.kind === 'poll');
    const pollId = poll.t === 'chat.message' ? poll.d.id : '';
    await testDb.db.poll.update({ where: { messageId: pollId }, data: { closesAt: new Date(1) } });
    a.send({ t: 'chat.vote', id: 'v', d: { messageId: pollId, option: 0 } });
    expect(await a.next((m) => m.t === 'ack' && m.d.id === 'v')).toMatchObject({
      d: { ok: false, error: { code: 'CONFLICT' } },
    });
    const textId =
      history.messages.length > 0
        ? (await host.call('GET', `/v1/rooms/${slug}/messages`)).json<{
            messages: { id: string; kind: string }[];
          }>().messages[0]?.id
        : '';
    a.send({ t: 'chat.vote', id: 'v2', d: { messageId: textId, option: 0 } });
    expect(await a.next((m) => m.t === 'ack' && m.d.id === 'v2')).toMatchObject({
      d: { ok: false, error: { code: 'NOT_FOUND' } },
    });
    a.socket.close();
  });
});
