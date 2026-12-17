import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const REQUEST_ID_HEADER = 'x-request-id';

/** Accept a caller's ID (from our own proxy or client) only if it is short and safe to log. */
const SAFE_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/**
 * Fastify `genReqId`: reuses a well-formed incoming `x-request-id` (so one ID follows
 * a request through the edge proxy and the API) and otherwise makes a new UUID.
 * The ID is also stored on the raw request, where pino-http picks it up.
 */
export function generateRequestId(req: IncomingMessage): string {
  const incoming = req.headers[REQUEST_ID_HEADER];
  const id = typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : randomUUID();
  (req as IncomingMessage & { id?: string }).id = id;
  return id;
}
