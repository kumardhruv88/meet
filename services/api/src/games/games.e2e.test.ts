import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { verifySeed, type LudoView, type ClashView, type TeenPattiView } from '@watchalong/games';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import { GamesService, type GameSnapshot } from './games.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;

beforeAll(async () => {
  testDb = await createTestDb();
  app = await createTestApp(testDb.db, []);
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
});

async function room() {
  const host = await actAs(app, testDb.db, 'host');
  const { slug } = (await host.call('POST', '/v1/rooms', { name: 'Games night' })).json<{
    slug: string;
  }>();
  await host.call('POST', `/v1/rooms/${slug}/join`);
  const friend = await actAs(app, testDb.db, 'friend');
  await friend.call('POST', `/v1/rooms/${slug}/join`);
  const outsider = await actAs(app, testDb.db, 'outsider');
  return { host, friend, outsider, slug };
}

const game = (r: { json: () => unknown }) => r.json() as GameSnapshot;

describe('room games', () => {
  it('runs a seeded ludo game with private views and commit-reveal', async () => {
    const { host, friend, outsider, slug } = await room();
    const base = `/v1/rooms/${slug}/game`;
    expect((await host.call('GET', base)).json()).toEqual({ game: null });
    expect((await outsider.call('GET', base)).statusCode).toBe(403);
    expect((await host.call('POST', base, { kind: 'chess' })).statusCode).toBe(400);

    const lobby = await host.call('POST', base, { kind: 'ludo', options: { tokens: 2 } });
    expect(lobby.statusCode).toBe(201);
    expect(game(lobby)).toMatchObject({
      status: 'lobby',
      you: 0,
      seats: [{ name: 'host', bot: false }],
    });
    expect((await host.call('POST', base, { kind: 'rummy' })).statusCode).toBe(409);
    expect((await friend.call('POST', `${base}/start`)).statusCode).toBe(403);
    expect((await host.call('POST', `${base}/start`)).statusCode).toBe(409);

    expect(game(await friend.call('POST', `${base}/join`)).you).toBe(1);
    expect(game(await friend.call('POST', `${base}/join`)).seats).toHaveLength(2);
    const started = game(await host.call('POST', `${base}/start`));
    expect(started).toMatchObject({
      status: 'playing',
      seed: null,
      waitingOn: [started.seats[0]?.id],
    });
    expect(started.commitment).toMatch(/^[0-9a-f]{64}$/);
    expect((started.view as LudoView).seed).toBeNull();
    expect((await friend.call('POST', `${base}/join`)).statusCode).toBe(409);

    // Out of turn, malformed and illegal moves are refused.
    expect(
      (await friend.call('POST', `${base}/moves`, { move: { type: 'roll' } })).statusCode,
    ).toBe(409);
    expect(
      (await host.call('POST', `${base}/moves`, { move: { type: 'move', token: 0 } })).statusCode,
    ).toBe(400);
    expect(
      (await host.call('POST', `${base}/moves`, { move: { type: 'roll', x: { y: 1 } } }))
        .statusCode,
    ).toBe(400);
    const rolled = game(await host.call('POST', `${base}/moves`, { move: { type: 'roll' } }));
    expect(rolled.version).toBe(started.version + 1);
    expect((rolled.view as LudoView).last).toMatchObject({ type: 'roll' });

    // Resigning ends a two-player game, and the seed then checks out.
    const mover = rolled.waitingOn[0] === rolled.seats[0]?.id ? host : friend;
    const other = mover === host ? friend : host;
    const over = game(await other.call('POST', `${base}/moves`, { move: { type: 'resign' } }));
    expect(over.status).toBe('over');
    expect(over.outcome?.winners).toEqual([mover.user.id]);
    expect(await verifySeed(over.seed ?? '', over.commitment ?? '')).toBe(true);
    expect((await host.call('POST', `${base}/moves`, { move: { type: 'roll' } })).statusCode).toBe(
      409,
    );
    expect((await host.call('DELETE', base)).statusCode).toBe(404);
    // A finished table makes way for a new one.
    expect((await friend.call('POST', base, { kind: 'colour-clash' })).statusCode).toBe(201);
  });

  it('keeps hands private and lets bots and timeouts move', async () => {
    const { host, friend, slug } = await room();
    const base = `/v1/rooms/${slug}/game`;
    await host.call('POST', base, { kind: 'colour-clash' });
    await friend.call('POST', `${base}/join`);
    expect((await friend.call('POST', `${base}/bots`)).statusCode).toBe(403);
    const withBot = game(await host.call('POST', `${base}/bots`));
    const bot = withBot.seats[2];
    expect(bot).toMatchObject({ bot: true, name: 'Bot 1' });
    const twoBots = game(await host.call('POST', `${base}/bots`));
    expect(
      game(
        await host.call(
          'DELETE',
          `${base}/seats/${encodeURIComponent(twoBots.seats[3]?.id ?? '')}`,
        ),
      ).seats,
    ).toHaveLength(3);
    expect((await host.call('DELETE', `${base}/seats/${host.user.id}`)).statusCode).toBe(409);
    await host.call('POST', `${base}/start`);

    const mine = (await host.call('GET', base)).json<{ game: GameSnapshot }>().game
      .view as ClashView;
    const theirs = (await friend.call('GET', base)).json<{ game: GameSnapshot }>().game
      .view as ClashView;
    expect(mine.hand).toHaveLength(7);
    expect(theirs.hand.map((c) => c.id)).not.toEqual(mine.hand.map((c) => c.id));
    expect(theirs.players[0]?.cards).toBe(7);
    expect(JSON.stringify(theirs)).not.toContain(JSON.stringify(mine.hand));

    // Timeouts act for absent humans; the bot plays on its own turn.
    const games = app.get(GamesService);
    const roomId = (await testDb.db.room.findUniqueOrThrow({ where: { slug } })).id;
    let snap = (await host.call('GET', base)).json<{ game: GameSnapshot }>().game;
    for (let i = 0; i < 12 && snap.status === 'playing'; i++) {
      await games.flush(roomId);
      snap = (await host.call('GET', base)).json<{ game: GameSnapshot }>().game;
    }
    expect(snap.version).toBeGreaterThan(3);

    expect((await friend.call('DELETE', base)).statusCode).toBe(403);
    expect(game(await host.call('DELETE', base)).status).toBe('over');
  });

  it('plays teen patti with blind cards hidden and leaves the lobby cleanly', async () => {
    const { host, friend, slug } = await room();
    const base = `/v1/rooms/${slug}/game`;
    expect(
      (await host.call('POST', base, { kind: 'teen-patti', options: { boot: 0 } })).statusCode,
    ).toBe(400);
    await host.call('POST', base, {
      kind: 'teen-patti',
      options: { boot: 5, chips: 100, rounds: 2 },
    });
    await friend.call('POST', `${base}/join`);
    // The host leaving hands the table to the friend.
    expect(game(await host.call('POST', `${base}/leave`)).hostId).toBe(friend.user.id);
    await host.call('POST', `${base}/join`);
    const started = game(await friend.call('POST', `${base}/start`));
    const view = started.view as TeenPattiView;
    expect(view).toMatchObject({ hand: null, pot: 10 });
    const seen = game(await friend.call('POST', `${base}/moves`, { move: { type: 'see' } }));
    expect((seen.view as TeenPattiView).hand).toHaveLength(3);
    expect(
      ((await host.call('GET', base)).json<{ game: GameSnapshot }>().game.view as TeenPattiView)
        .hand,
    ).toBeNull();
    expect((await host.call('POST', `${base}/leave`)).statusCode).toBe(409);

    // A lone lobby closes when its last human leaves.
    await host.call('DELETE', base);
    await host.call('POST', base, { kind: 'rummy' });
    expect(game(await host.call('POST', `${base}/leave`)).status).toBe('over');
  });

  it('guards seats, fills tables and lets a room host end a game', async () => {
    const { host, friend, outsider, slug } = await room();
    const base = `/v1/rooms/${slug}/game`;
    await friend.call('POST', base, { kind: 'ludo', options: { tokens: 4 } });
    expect((await host.call('POST', `${base}/bots`)).statusCode).toBe(200);
    expect((await host.call('DELETE', `${base}/seats/${friend.user.id}`)).statusCode).toBe(409);
    await friend.call('POST', `${base}/bots`);
    await friend.call('POST', `${base}/bots`);
    // Four seats is a full Ludo table.
    expect((await host.call('POST', `${base}/join`)).statusCode).toBe(409);
    expect((await friend.call('POST', `${base}/bots`)).statusCode).toBe(409);
    expect((await outsider.call('POST', `${base}/join`)).statusCode).toBe(403);
    expect((await host.call('POST', `${base}/moves`, { move: { type: 'roll' } })).statusCode).toBe(
      409,
    );
    await friend.call('POST', `${base}/start`);
    expect((await friend.call('POST', `${base}/leave`)).statusCode).toBe(409);
    expect((await host.call('POST', `${base}/moves`, { move: { type: 'roll' } })).statusCode).toBe(
      403,
    );
    // The room host may end a table someone else opened.
    expect(game(await host.call('DELETE', base)).status).toBe('over');
  });
});
