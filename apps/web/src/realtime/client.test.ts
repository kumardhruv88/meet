import type { ServerMessage } from '@watchalong/protocol';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { joined, snapshot, socketFactory } from '../test/fake-socket';
import { CLOSE, RealtimeClient, RealtimeError, type RealtimeConfig } from './client';

const URL_BASE = 'ws://api.test/v1/ws';

function setup(config: Partial<RealtimeConfig> = {}, getTicketImpl?: () => Promise<never>) {
  const factory = socketFactory();
  let tickets = 0;
  const getTicket = vi.fn(
    getTicketImpl ??
      (() => {
        tickets += 1;
        return Promise.resolve({ url: URL_BASE, ticket: `fresh${String(tickets)}` });
      }),
  );
  const network = new EventTarget();
  let ids = 0;
  const client = new RealtimeClient({
    initialTicket: { url: URL_BASE, ticket: 'join' },
    getTicket,
    createSocket: factory.create,
    network,
    random: () => 0.5, // backoff = 75 % of the ceiling
    newId: () => `id${String(++ids)}`,
    config,
  });
  const received: ServerMessage[] = [];
  client.subscribe((m) => received.push(m));
  const statuses: string[] = [];
  client.onStatus((s) => statuses.push(s.status));
  /** Sequenced room events delivered so far. */
  const seqs = () => received.filter((m) => m.seq !== undefined).map((m) => m.seq);
  return { client, factory, getTicket, network, received, statuses, seqs };
}

type Env = ReturnType<typeof setup>;

/** Opens the current socket and sends the connect snapshot. */
function serverAccepts(env: Env, seq = 0) {
  const socket = env.factory.last;
  socket.open();
  socket.push(snapshot(seq));
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('RealtimeClient', () => {
  it('connects with the join ticket and is open once the snapshot arrives', () => {
    const env = setup();
    env.client.start();
    env.client.start(); // idempotent
    expect(env.factory.sockets).toHaveLength(1);
    expect(env.factory.last.ticket).toBe('join');
    expect(env.client.status.status).toBe('connecting');
    serverAccepts(env, 7);
    expect(env.client.status).toEqual({ status: 'open', attempt: 0, reason: null });
    expect(env.client.lastSeq).toBe(7);
    expect(env.received[0]?.t).toBe('room.snapshot');
    expect(env.getTicket).not.toHaveBeenCalled();
    // A clock sample is taken straight away.
    expect(env.factory.last.sentOf('clock.ping')).toHaveLength(1);
  });

  it('commands resolve on ack and reject with the server problem', async () => {
    const env = setup();
    env.client.start();
    const socket = serverAccepts(env);
    const ok = env.client.send('sync.cmd', { op: 'pause' });
    const no = env.client.send('sync.cmd', { op: 'play' });
    const [a, b] = socket.sentOf('sync.cmd');
    expect(a?.id).toBeDefined();
    socket.ack(a?.id ?? '');
    socket.ack(b?.id ?? '', false);
    await expect(ok).resolves.toBeUndefined();
    const error = await no.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RealtimeError);
    expect(error).toMatchObject({ code: 'FORBIDDEN', problem: { status: 403 } });
    // Acks for unknown ids are ignored.
    socket.ack('nobody');
  });

  it('rejects invalid commands before sending and times out unanswered ones', async () => {
    const env = setup({ ackTimeoutMs: 1000 });
    env.client.start();
    const socket = serverAccepts(env);
    await expect(env.client.send('sync.cmd', { op: 'seek', position: -5 })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const pending = env.client.send('presence.update', { status: 'away' });
    const caught = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1001);
    expect(await caught).toMatchObject({ code: 'TIMEOUT' });
    expect(socket.sentOf('sync.cmd')).toHaveLength(0);
  });

  it('delivers room events in seq order, holding back after a gap', async () => {
    const env = setup({ gapWaitMs: 500 });
    env.client.start();
    const socket = serverAccepts(env, 2);
    socket.push(joined(4));
    socket.push(joined(3));
    socket.push(joined(3)); // duplicate
    socket.push({ t: 'sync.correct', d: { kind: 'seek', position: 3 } });
    expect(env.seqs()).toEqual([3, 4]);
    // The gap healed by itself: no replay requested.
    await vi.advanceTimersByTimeAsync(600);
    expect(socket.sentOf('resume')).toHaveLength(0);
  });

  it('asks for a replay when a gap does not fill, then carries on in order', async () => {
    const env = setup({ gapWaitMs: 500 });
    env.client.start();
    const socket = serverAccepts(env, 0);
    socket.push(joined(1));
    socket.push(joined(3));
    socket.push(joined(5));
    await vi.advanceTimersByTimeAsync(499);
    expect(socket.sentOf('resume')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2);
    const [resume] = socket.sentOf('resume');
    expect(resume?.d).toEqual({ lastSeq: 1 });
    socket.push(joined(2));
    socket.push(joined(3));
    socket.push(joined(4));
    socket.ack(resume?.id ?? '');
    expect(env.seqs()).toEqual([1, 2, 3, 4, 5]);
  });

  it('falls back to a fresh snapshot when the server cannot replay', async () => {
    const env = setup({ gapWaitMs: 100 });
    env.client.start();
    const socket = serverAccepts(env, 0);
    socket.push(joined(10));
    socket.push(joined(12));
    await vi.advanceTimersByTimeAsync(150);
    const [resume] = socket.sentOf('resume');
    socket.push(snapshot(11));
    socket.ack(resume?.id ?? '');
    expect(env.client.lastSeq).toBe(12);
    expect(env.seqs()).toEqual([12]);
    expect(env.received.filter((m) => m.t === 'room.snapshot')).toHaveLength(2);
  });

  it('resynchronises at once when too much is held back', () => {
    const env = setup({ gapWaitMs: 60_000 });
    env.client.start();
    const socket = serverAccepts(env, 0);
    for (let seq = 2; seq <= 503; seq++) socket.push(joined(seq));
    expect(socket.sentOf('resume')).toHaveLength(1);
  });

  it('reconnects with backoff and a fresh ticket, then resumes from the last seq', async () => {
    const env = setup();
    env.client.start();
    const first = serverAccepts(env, 3);
    first.push(joined(4));
    first.drop(1006);
    expect(env.client.status).toEqual({ status: 'reconnecting', attempt: 1, reason: null });

    await vi.advanceTimersByTimeAsync(374); // 0.75 × 500 ms
    expect(env.factory.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(env.factory.sockets).toHaveLength(2);
    expect(env.factory.last.ticket).toBe('fresh1');

    // The server moved on to seq 6 while we were away.
    const second = serverAccepts(env, 6);
    const [resume] = second.sentOf('resume');
    expect(resume?.d).toEqual({ lastSeq: 4 });
    second.push(joined(5));
    second.push(joined(6));
    second.push(joined(7));
    second.ack(resume?.id ?? '');
    expect(env.seqs()).toEqual([4, 5, 6, 7]);
    expect(env.client.status).toEqual({ status: 'open', attempt: 0, reason: null });
    // Events from the old socket are ignored.
    first.push(joined(8));
    expect(env.seqs()).toEqual([4, 5, 6, 7]);
  });

  it('does not resume when nothing was missed, and starts over if the server lost its log', async () => {
    const env = setup();
    env.client.start();
    serverAccepts(env, 5).drop();
    await vi.advanceTimersByTimeAsync(375);
    serverAccepts(env, 5);
    expect(env.factory.last.sentOf('resume')).toHaveLength(0);
    env.factory.last.drop();
    await vi.advanceTimersByTimeAsync(375);
    serverAccepts(env, 1); // server restarted with an empty log
    expect(env.factory.last.sentOf('resume')).toHaveLength(0);
    expect(env.client.lastSeq).toBe(1);
  });

  it('backs off exponentially up to the cap while the server stays away', async () => {
    const env = setup({ baseBackoffMs: 100, maxBackoffMs: 400 });
    env.client.start();
    env.factory.last.drop();
    const delays = [75, 150, 300, 300];
    for (const [i, delay] of delays.entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(env.factory.sockets).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(env.factory.sockets).toHaveLength(i + 2);
      env.factory.last.drop(CLOSE.INVALID_TICKET);
    }
    expect(env.client.status.attempt).toBe(5);
  });

  it('queues commands while offline and sends them after reconnecting', async () => {
    const env = setup();
    env.client.start();
    serverAccepts(env).drop();
    const queued = env.client.send('sync.cmd', { op: 'pause' });
    await vi.advanceTimersByTimeAsync(375);
    const socket = env.factory.last;
    expect(socket.sent).toHaveLength(0);
    serverAccepts(env);
    const [cmd] = socket.sentOf('sync.cmd');
    expect(cmd?.d).toEqual({ op: 'pause' });
    socket.ack(cmd?.id ?? '');
    await expect(queued).resolves.toBeUndefined();
  });

  it('re-sends commands that were in flight when the connection dropped, with the same id', async () => {
    const env = setup();
    env.client.start();
    const first = serverAccepts(env);
    const a = env.client.send('sync.cmd', { op: 'play' });
    const b = env.client.send('presence.update', { status: 'away' });
    const ids = first.sent.filter((m) => m.id !== undefined).map((m) => m.id);
    first.drop();
    await vi.advanceTimersByTimeAsync(375);
    const second = serverAccepts(env);
    const resent = second.sent.filter((m) => m.t !== 'clock.ping');
    expect(resent.map((m) => m.id)).toEqual(ids);
    for (const id of ids) second.ack(id ?? '');
    await expect(Promise.all([a, b])).resolves.toEqual([undefined, undefined]);
  });

  it('drops queued commands that waited too long or overflowed the queue', async () => {
    const env = setup({ maxQueue: 2, queueTtlMs: 1000 });
    env.client.start();
    const results = [
      env.client.send('presence.update', { status: 'away' }),
      env.client.send('presence.update', { status: 'active' }),
      env.client.send('presence.update', { status: 'away' }),
    ].map((p) => p.catch((e: unknown) => e));
    expect(await results[0]).toMatchObject({ code: 'OFFLINE' });
    await vi.advanceTimersByTimeAsync(1001);
    serverAccepts(env);
    expect(await results[1]).toMatchObject({ code: 'OFFLINE' });
    expect(await results[2]).toMatchObject({ code: 'OFFLINE' });
    expect(env.factory.last.sentOf('presence.update')).toHaveLength(0);
  });

  it('stops for good when removed from the room, failing what was waiting', async () => {
    const env = setup();
    env.client.start();
    const socket = serverAccepts(env);
    const pending = env.client.send('sync.cmd', { op: 'pause' }).catch((e: unknown) => e);
    socket.drop(CLOSE.REMOVED);
    expect(env.client.status).toMatchObject({ status: 'closed', reason: 'removed' });
    expect(await pending).toMatchObject({ code: 'CLOSED' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(env.factory.sockets).toHaveLength(1);
    await expect(env.client.send('sync.cmd', { op: 'pause' })).rejects.toMatchObject({
      code: 'CLOSED',
    });
  });

  it('stops when the API refuses a new ticket, and retries other ticket failures', async () => {
    const refused = setup({}, () =>
      Promise.reject(Object.assign(new Error('no'), { status: 403 })),
    );
    refused.client.start();
    refused.factory.last.drop();
    await vi.advanceTimersByTimeAsync(375);
    expect(refused.client.status).toMatchObject({ status: 'closed', reason: 'forbidden' });

    const flaky = setup({}, () => Promise.reject(new Error('network')));
    flaky.client.start();
    flaky.factory.last.drop();
    await vi.advanceTimersByTimeAsync(375);
    expect(flaky.client.status).toMatchObject({ status: 'reconnecting', attempt: 2 });
    flaky.client.close();
  });

  it('treats a silent connection as dead and reconnects', async () => {
    const env = setup({ pingIntervalMs: 1000, deadAfterMs: 2500 });
    env.client.start();
    const socket = serverAccepts(env);
    await vi.advanceTimersByTimeAsync(2000);
    expect(socket.sentOf('clock.ping').length).toBeGreaterThanOrEqual(3);
    await vi.advanceTimersByTimeAsync(1000);
    expect(socket.closedWith).toBe(1000);
    expect(env.client.status.status).toBe('reconnecting');
  });

  it('samples the clock from pongs', () => {
    const env = setup();
    env.client.start();
    const socket = serverAccepts(env);
    const t0 = socket.sentOf('clock.ping')[0]?.d.t0 ?? 0;
    vi.advanceTimersByTime(40);
    socket.push({ t: 'clock.pong', d: { t0, ts: t0 + 5_020 } });
    expect(env.client.clock.estimate).toEqual({ offset: 5_000, rtt: 40 });
    expect(env.received.at(-1)?.t).toBe('clock.pong');
  });

  it('goes offline at once and reconnects as soon as the network is back', async () => {
    const env = setup();
    env.client.start();
    serverAccepts(env);
    env.network.dispatchEvent(new Event('offline'));
    expect(env.client.status.status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(env.factory.sockets).toHaveLength(1);
    env.network.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(env.factory.sockets).toHaveLength(2);
    // Online while already connected changes nothing.
    env.network.dispatchEvent(new Event('online'));
    expect(env.factory.sockets).toHaveLength(2);
  });

  it('going offline while waiting to reconnect cancels the pending retry', async () => {
    const env = setup();
    env.client.start();
    serverAccepts(env).drop();
    env.network.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(env.factory.sockets).toHaveLength(1);
  });

  it('only sends drift reports while connected, and ignores junk frames', () => {
    const env = setup();
    const report = { mediaId: 'yt:dQw4w9WgXcQ', position: 1, rate: 1, buffering: false };
    expect(env.client.notify('sync.report', { ...report, adPlaying: false })).toBe(false);
    env.client.start();
    const socket = serverAccepts(env);
    expect(env.client.notify('sync.report', { ...report, adPlaying: false })).toBe(true);
    expect(socket.sentOf('sync.report')).toHaveLength(1);
    const count = env.received.length;
    socket.pushRaw('{not json');
    socket.pushRaw(new ArrayBuffer(2));
    socket.pushRaw(JSON.stringify({ t: 'sync.state', d: { nope: true } }));
    expect(env.received).toHaveLength(count);
  });

  it('close() is final and unsubscribing stops delivery', () => {
    const env = setup();
    const seen: string[] = [];
    const off = env.client.subscribe((m) => seen.push(m.t));
    const offStatus = env.client.onStatus(() => undefined);
    env.client.start();
    const socket = serverAccepts(env);
    off();
    offStatus();
    socket.push(joined(1));
    expect(seen).toEqual(['room.snapshot']);
    env.client.close();
    env.client.close();
    expect(env.client.status).toMatchObject({ status: 'closed', reason: 'left' });
    expect(socket.closedWith).toBe(1000);
    expect(env.statuses).toEqual(['connecting', 'open', 'closed']);
  });

  it('recovers when the socket cannot even be created', async () => {
    const factory = socketFactory();
    let fail = true;
    const client = new RealtimeClient({
      getTicket: () => Promise.resolve({ url: URL_BASE, ticket: 't' }),
      createSocket: (url) => {
        if (fail) throw new Error('blocked');
        return factory.create(url);
      },
      network: null,
      random: () => 0.5,
    });
    client.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.status.status).toBe('reconnecting');
    fail = false;
    await vi.advanceTimersByTimeAsync(375);
    expect(factory.sockets).toHaveLength(1);
    client.close();
  });

  it('property: whatever order and duplication the server delivers, listeners see each seq once, in order', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 40 }).chain((n) =>
          fc.tuple(
            fc.constant(n),
            fc.array(fc.integer({ min: 1, max: n }), { maxLength: 20 }),
            fc.shuffledSubarray(
              Array.from({ length: n }, (_, i) => i + 1),
              { minLength: n },
            ),
          ),
        ),
        ([n, dupes, order]) => {
          const env = setup({ gapWaitMs: 1_000_000 });
          env.client.start();
          const socket = serverAccepts(env, 0);
          for (const seq of [...order, ...dupes]) socket.push(joined(seq));
          expect(env.seqs()).toEqual(Array.from({ length: n }, (_, i) => i + 1));
          env.client.close();
        },
      ),
    );
  });
});
