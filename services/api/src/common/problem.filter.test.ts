import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { problem } from '@watchalong/protocol';
import { describe, expect, it } from 'vitest';
import { ProblemException, toProblem } from './problem.filter.js';

describe('toProblem', () => {
  it.each([
    [new BadRequestException(), 'BAD_MESSAGE', 400],
    [new UnauthorizedException(), 'UNAUTHENTICATED', 401],
    [new ForbiddenException(), 'FORBIDDEN', 403],
    [new HttpException('x', 409), 'CONFLICT', 409],
    [new HttpException('x', 429), 'RATE_LIMITED', 429],
    [new HttpException('x', 418), 'BAD_MESSAGE', 400],
    [new ServiceUnavailableException(), 'UNAVAILABLE', 503],
    [new HttpException('x', 502), 'INTERNAL', 500],
    [new Error('boom'), 'INTERNAL', 500],
    ['a string', 'INTERNAL', 500],
    [null, 'INTERNAL', 500],
  ])('%s → %s', (error, code, status) => {
    const body = toProblem(error, 'trace-1');
    expect(body).toMatchObject({ code, status, traceId: 'trace-1' });
  });

  it('maps framework errors that only carry statusCode', () => {
    expect(toProblem({ statusCode: 413 }, 't').code).toBe('PAYLOAD_TOO_LARGE');
    expect(toProblem({ statusCode: 415 }, 't').code).toBe('BAD_MESSAGE');
  });

  it('ignores nonsense statusCode values', () => {
    expect(toProblem({ statusCode: 200 }, 't').code).toBe('INTERNAL');
    expect(toProblem({ statusCode: '404' }, 't').code).toBe('INTERNAL');
  });

  it('never copies an exception message into the response', () => {
    const body = toProblem(new BadRequestException('internal: table users missing'), 't');
    expect(JSON.stringify(body)).not.toContain('table users');
  });

  it('passes a ProblemException body through and stamps the traceId', () => {
    const original = problem('ROOM_FULL', { detail: 'Max 12 people' });
    const error = new ProblemException(original);
    expect(error.message).toBe('Max 12 people');
    expect(toProblem(error, 'abc')).toEqual({ ...original, traceId: 'abc' });
  });

  it('uses the title as the ProblemException message when there is no detail', () => {
    expect(new ProblemException(problem('FORBIDDEN')).message).toBe('Not allowed');
  });
});
