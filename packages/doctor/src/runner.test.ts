import { describe, expect, it } from 'vitest';
import { exitCode, formatReport, runChecks, sanitize, type Check } from './runner.js';

const ok = (name: string, detail = 'fine'): Check => ({
  name,
  required: true,
  run: () => Promise.resolve(detail),
});
const failing = (name: string, required: boolean, message: string): Check => ({
  name,
  required,
  hint: `fix ${name}`,
  run: () => Promise.reject(new Error(message)),
});

describe('sanitize', () => {
  it('removes credentials from URLs', () => {
    expect(sanitize('connect rediss://default:tok3n@host:6379 failed')).toBe(
      'connect rediss://***:***@host:6379 failed',
    );
    expect(sanitize('postgresql://owner:p%40ss@db/x and postgres://a:b@c/d')).toBe(
      'postgresql://***:***@db/x and postgres://***:***@c/d',
    );
  });

  it('leaves other text alone', () => {
    expect(sanitize('ECONNREFUSED 127.0.0.1:5432 at http://localhost:8025')).toBe(
      'ECONNREFUSED 127.0.0.1:5432 at http://localhost:8025',
    );
  });
});

describe('runChecks', () => {
  it('reports successes, required failures and optional warnings', async () => {
    const results = await runChecks([
      ok('A'),
      failing('B', true, 'down'),
      failing('C', false, 'not running'),
    ]);
    expect(results.map((r) => [r.name, r.status, r.detail])).toEqual([
      ['A', 'ok', 'fine'],
      ['B', 'fail', 'down'],
      ['C', 'warn', 'not running'],
    ]);
    expect(results[1]?.hint).toBe('fix B');
  });

  it('times out slow checks and aborts their signal', async () => {
    let aborted = false;
    const slow: Check = {
      name: 'Slow',
      required: true,
      run: (signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            aborted = true;
          });
          setTimeout(() => {
            resolve('late');
          }, 1_000);
        }),
    };
    const [result] = await runChecks([slow], { timeoutMs: 20 });
    expect(result).toMatchObject({ status: 'fail', detail: 'timed out after 20 ms' });
    expect(aborted).toBe(true);
  });

  it('runs checks concurrently', async () => {
    const delay = (name: string): Check => ({
      name,
      required: true,
      run: () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve('ok');
          }, 50);
        }),
    });
    const started = performance.now();
    await runChecks([delay('a'), delay('b'), delay('c'), delay('d')]);
    expect(performance.now() - started).toBeLessThan(180);
  });

  it('sanitises credentials in failure messages and handles non-Error throws', async () => {
    const results = await runChecks([
      failing('Redis', true, 'bad rediss://default:SECRET@host:6379'),
      { name: 'Weird', required: true, run: () => Promise.reject(new Error('')) },
    ]);
    expect(results[0]?.detail).not.toContain('SECRET');
    expect(results[1]?.detail).toBe('unknown error');
  });

  it('measures duration with the injected clock', async () => {
    let t = 0;
    const [result] = await runChecks([ok('A')], { now: () => (t += 5) });
    expect(result?.durationMs).toBe(5);
  });
});

describe('formatReport and exitCode', () => {
  it('summarises a fully passing run', async () => {
    const results = await runChecks([ok('Postgres', 'PG 17')], { now: () => 0 });
    expect(formatReport(results)).toBe('✔ Postgres  PG 17 (0 ms)\n\nAll checks passed.');
    expect(exitCode(results)).toBe(0);
  });

  it('shows hints and warnings without failing', async () => {
    const results = await runChecks([ok('Postgres'), failing('LiveKit', false, 'down')], {
      now: () => 0,
    });
    const report = formatReport(results);
    expect(report).toContain('! LiveKit   down (0 ms)\n            → fix LiveKit');
    expect(report).toContain('All required checks passed (1 optional warning(s)).');
    expect(exitCode(results)).toBe(0);
  });

  it('fails when a required check fails', async () => {
    const results = await runChecks([failing('Redis', true, 'down')]);
    expect(formatReport(results)).toContain('1 required check(s) failed.');
    expect(exitCode(results)).toBe(1);
  });
});
