import {
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { from, of, switchMap, type Observable } from 'rxjs';
import type { KeyValueStore } from '../kv.js';
import { KV } from '../tokens.js';
import { fail } from './http.js';

export const IDEMPOTENCY_HEADER = 'idempotency-key';
export const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;
const KEY_PATTERN = /^[\w-]{8,100}$/;

interface Stored {
  status: number;
  body: unknown;
}

/**
 * Makes a create endpoint safe to retry: a request carrying the same
 * `Idempotency-Key` (per caller and route) within 24 h gets the first
 * response again instead of creating a second resource.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(@Inject(KV) private readonly kv: KeyValueStore) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const header = request.headers[IDEMPOTENCY_HEADER];
    if (header === undefined) return next.handle();
    if (typeof header !== 'string' || !KEY_PATTERN.test(header)) {
      fail('BAD_MESSAGE', 'Idempotency-Key must be 8–100 letters, digits, _ or -.');
    }
    const caller = request.headers.authorization ?? `ip:${request.ip}`;
    const key = `idem:${caller.slice(-64)}:${request.method}:${request.routeOptions.url ?? request.url}:${header}`;

    return from(this.kv.get(key)).pipe(
      switchMap((raw) => {
        if (raw !== null) {
          const stored = JSON.parse(raw) as Stored;
          void reply.status(stored.status).header('idempotent-replayed', 'true');
          return of(stored.body);
        }
        return next.handle().pipe(
          switchMap(async (body: unknown) => {
            await this.kv.set(
              key,
              JSON.stringify({ status: reply.statusCode, body }),
              IDEMPOTENCY_TTL_SECONDS,
            );
            return body;
          }),
        );
      }),
    );
  }
}
