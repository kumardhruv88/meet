import { afterEach, describe, expect, it, vi } from 'vitest';
import { runReadiness, type ReadinessCheck } from './readiness.js';

afterEach(() => {
  vi.useRealTimers();
});

const ok = (name: string): ReadinessCheck => ({ name, check: () => Promise.resolve() });

describe('runReadiness', () => {
  it('is ready with no checks', async () => {
    await expect(runReadiness([], 100)).resolves.toEqual({ ready: true, checks: {}, errors: {} });
  });

  it('reports each outcome and keeps errors for the log', async () => {
    const report = await runReadiness(
      [ok('a'), { name: 'b', check: () => Promise.reject(new Error('refused')) }],
      100,
    );
    expect(report).toEqual({
      ready: false,
      checks: { a: 'ok', b: 'fail' },
      errors: { b: 'refused' },
    });
  });

  it('stringifies non-Error rejections', async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const report = await runReadiness([{ name: 'x', check: () => Promise.reject('nope') }], 100);
    expect(report.errors).toEqual({ x: 'nope' });
  });

  it('times out a hanging check and aborts its signal', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const hanging: ReadinessCheck = {
      name: 'slow',
      check: (s) => {
        signal = s;
        return new Promise(() => undefined);
      },
    };
    const pending = runReadiness([hanging, ok('fast')], 2_000);
    await vi.advanceTimersByTimeAsync(2_000);
    const report = await pending;
    expect(report.checks).toEqual({ slow: 'timeout', fast: 'ok' });
    expect(report.errors.slow).toBe('timed out after 2000 ms');
    expect(signal?.aborted).toBe(true);
  });

  it('runs checks concurrently', async () => {
    vi.useFakeTimers();
    const delayed = (name: string): ReadinessCheck => ({
      name,
      check: () => new Promise((resolve) => setTimeout(resolve, 900)),
    });
    const pending = runReadiness([delayed('a'), delayed('b'), delayed('c')], 1_000);
    await vi.advanceTimersByTimeAsync(950);
    expect((await pending).ready).toBe(true);
  });
});
