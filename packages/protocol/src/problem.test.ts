import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ERROR_CODES, ProblemDetails, fieldErrors, problem, type ErrorCode } from './problem.js';

describe('problem', () => {
  it('builds RFC 9457 problem details with a stable code', () => {
    expect(problem('RATE_LIMITED', { detail: 'slow down', traceId: 'abc' })).toEqual({
      type: 'https://watchalong.app/problems/rate-limited',
      title: 'Too many requests',
      status: 429,
      code: 'RATE_LIMITED',
      detail: 'slow down',
      traceId: 'abc',
    });
  });

  it('omits optional fields that were not given', () => {
    expect(Object.keys(problem('NOT_FOUND'))).toEqual(['type', 'title', 'status', 'code']);
  });

  it('produces valid ProblemDetails for every error code', () => {
    for (const code of Object.keys(ERROR_CODES) as ErrorCode[]) {
      const p = problem(code, { errors: [{ path: 'x', message: 'bad' }] });
      expect(ProblemDetails.parse(p)).toEqual(p);
      expect(p.status).toBeGreaterThanOrEqual(400);
    }
  });

  it('rejects unknown codes and out-of-range statuses', () => {
    const valid = problem('INTERNAL');
    expect(ProblemDetails.safeParse({ ...valid, code: 'NOPE' }).success).toBe(false);
    expect(ProblemDetails.safeParse({ ...valid, status: 200 }).success).toBe(false);
  });
});

describe('fieldErrors', () => {
  it('flattens zod issues into dotted paths', () => {
    const schema = z.object({ a: z.object({ b: z.number() }), c: z.string() });
    const result = schema.safeParse({ a: { b: 'x' } });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(fieldErrors(result.error).map((e) => e.path)).toEqual(['a.b', 'c']);
  });

  it('labels root-level issues', () => {
    const result = z.number().safeParse('x');
    if (result.success) throw new Error('expected failure');
    expect(fieldErrors(result.error)[0]?.path).toBe('(root)');
  });
});
