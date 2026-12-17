import type { FastifyInstance } from 'fastify';
import { problem } from '@watchalong/protocol';
import { assertKey, type Storage } from './storage.js';

/**
 * `GET /v1/files/<key>`: chat images when storage has no public URL of its own
 * (the filesystem driver in development). Keys hold random ids, so a URL is
 * the capability; the bytes are always images the API re-encoded itself.
 */
export function serveFiles(fastify: FastifyInstance, storage: Storage): void {
  fastify.get<{ Params: { '*': string } }>('/v1/files/*', async (request, reply) => {
    const key = request.params['*'];
    try {
      assertKey(key);
    } catch {
      return reply.code(404).type('application/problem+json').send(problem('NOT_FOUND'));
    }
    const file = await storage.get(key);
    if (!file?.contentType.startsWith('image/'))
      return reply.code(404).type('application/problem+json').send(problem('NOT_FOUND'));
    return reply
      .header('content-type', file.contentType)
      .header('x-content-type-options', 'nosniff')
      .header('content-disposition', 'inline')
      .header('cache-control', 'public, max-age=31536000, immutable')
      .header('cross-origin-resource-policy', 'cross-origin')
      .send(file.body);
  });
}
