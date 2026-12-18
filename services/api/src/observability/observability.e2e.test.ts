import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { traceFields } from '../logger.js';
import { createTestApp, testEnv } from '../test/app.js';
import { actAs } from '../test/session.js';
import { statusClass } from './metrics.js';

let testDb: TestDb;
let open: NestFastifyApplication;
let locked: NestFastifyApplication;
let prod: NestFastifyApplication;

beforeAll(async () => {
  testDb = await createTestDb();
  open = await createTestApp(testDb.db);
  locked = await createTestApp(testDb.db, [], {
    ...testEnv,
    METRICS_TOKEN: 'scrape-token-1234567',
  });
  prod = await createTestApp(testDb.db, [], { ...testEnv, NODE_ENV: 'production' });
});
afterAll(async () => {
  await Promise.all([open.close(), locked.close(), prod.close()]);
  await testDb.close();
});

const scrape = (app: NestFastifyApplication, auth?: string) =>
  app
    .getHttpAdapter()
    .getInstance()
    .inject({
      method: 'GET',
      url: '/metrics',
      headers: auth === undefined ? {} : { authorization: auth },
    });

describe('/metrics', () => {
  it('reports request latency by route template and status class', async () => {
    await open.getHttpAdapter().getInstance().inject({ method: 'GET', url: '/health' });
    const res = await scrape(open);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toMatch(
      /watchalong_http_request_duration_seconds_count\{method="GET",route="\/health",status="2xx"\} 1/,
    );
    expect(res.body).not.toContain('route="/metrics"');
  });

  it('needs the bearer token when one is set, and hides in production without one', async () => {
    expect((await scrape(locked)).statusCode).toBe(404);
    expect((await scrape(locked, 'Bearer wrong')).statusCode).toBe(404);
    expect((await scrape(locked, 'Bearer scrape-token-1234567')).statusCode).toBe(200);
    expect((await scrape(prod)).statusCode).toBe(404);
  });
});

describe('POST /v1/telemetry/qoe', () => {
  it('folds client digests into the QoE histograms', async () => {
    const me = await actAs(open, testDb.db, 'viewer');
    const ok = await me.call('POST', '/v1/telemetry/qoe', {
      kind: 'content',
      freezeRatio: 0.01,
      concealmentRatio: 0.002,
      rttMs: 80,
      driftMs: 40,
    });
    expect(ok.statusCode).toBe(204);
    expect((await me.call('POST', '/v1/telemetry/qoe', { kind: 'call' })).statusCode).toBe(204);
    expect((await me.call('POST', '/v1/telemetry/qoe', { kind: 'x' })).statusCode).toBe(400);
    expect(
      (await me.call('POST', '/v1/telemetry/qoe', { kind: 'call', freezeRatio: 2 })).statusCode,
    ).toBe(400);
    const body = (await scrape(open)).body;
    expect(body).toMatch(/watchalong_qoe_video_freeze_ratio_count\{kind="content"\} 1/);
    expect(body).toMatch(/watchalong_qoe_rtt_seconds_sum 0\.08/);
    expect(body).toMatch(/watchalong_qoe_sync_drift_seconds_count 1/);
  });
});

describe('helpers', () => {
  it('buckets statuses and is quiet without a span', () => {
    expect(statusClass(204)).toBe('2xx');
    expect(statusClass(503)).toBe('5xx');
    expect(traceFields()).toEqual({});
  });
});
