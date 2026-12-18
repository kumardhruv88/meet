import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { captureException } from '@sentry/node';
import { problem, type ErrorCode, type ProblemDetails } from '@watchalong/protocol';
import type { FastifyReply, FastifyRequest } from 'fastify';

/** Thrown by app code to send a specific Problem Details response. */
export class ProblemException extends Error {
  constructor(readonly body: ProblemDetails) {
    super(body.detail ?? body.title);
    this.name = 'ProblemException';
  }
}

const CODE_BY_STATUS: Partial<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_MESSAGE',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHENTICATED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.METHOD_NOT_ALLOWED]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'BAD_MESSAGE',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'UNAVAILABLE',
};

/** Fastify's own errors (bad JSON, body too large) carry a statusCode. */
function statusOf(error: unknown): number | undefined {
  if (error instanceof HttpException) return error.getStatus();
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const { statusCode } = error;
    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 600) return statusCode;
  }
  return undefined;
}

/**
 * Maps every error to RFC 9457 Problem Details (`application/problem+json`) with a
 * stable `code` and the request ID as `traceId`. Unexpected errors are logged in
 * full but never described to the client.
 */
export function toProblem(error: unknown, traceId: string): ProblemDetails {
  if (error instanceof ProblemException) return { ...error.body, traceId };
  const status = statusOf(error);
  if (status === undefined || status >= 500) {
    if (status === HttpStatus.SERVICE_UNAVAILABLE) return problem('UNAVAILABLE', { traceId });
    return problem('INTERNAL', { traceId });
  }
  const code = CODE_BY_STATUS[status] ?? 'BAD_MESSAGE';
  return problem(code, { traceId });
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemFilter');

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const body = toProblem(error, request.id);
    if (body.status >= 500) {
      this.logger.error({ err: error, reqId: request.id }, 'Unhandled error');
      // A no-op unless SENTRY_DSN set up the client at boot.
      captureException(error, {
        tags: { route: request.routeOptions.url ?? 'unmatched' },
        extra: { reqId: request.id },
      });
    }
    void reply.status(body.status).type('application/problem+json').send(body);
  }
}
