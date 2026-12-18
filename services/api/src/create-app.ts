import 'reflect-metadata';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyMultipart from '@fastify/multipart';
import fastifyWebsocket from '@fastify/websocket';
import { MAX_MESSAGE_LENGTH } from '@watchalong/protocol';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule, type AppModuleOptions } from './app.module.js';
import { IMAGE_MAX_BYTES } from './chat/images.js';
import { REQUEST_ID_HEADER, generateRequestId } from './common/request-id.js';
import type { Metrics } from './observability/metrics.js';
import { statusClass } from './observability/metrics.js';
import { RealtimeGateway } from './realtime/gateway.js';
import { serveFiles } from './storage/files-route.js';
import type { Storage } from './storage/storage.js';
import { METRICS, STORAGE } from './tokens.js';

/** Request bodies above this are rejected with 413 (image uploads have their own, larger limit). */
export const BODY_LIMIT_BYTES = 1024 * 1024;

/**
 * Builds the API without listening, so tests can drive it through
 * `fastify.inject()` and `main.ts` can add process-level concerns.
 */
export async function createApp(options: AppModuleOptions): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    bodyLimit: BODY_LIMIT_BYTES,
    genReqId: generateRequestId,
    requestIdHeader: false,
    // In production Caddy sits in front on the same host or Docker network; trust
    // X-Forwarded-* only from loopback and private addresses, never the internet.
    trustProxy: options.env.NODE_ENV === 'production' ? 'loopback,uniquelocal' : false,
    return503OnClosing: true,
  });
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(options),
    adapter,
    // Nest types this as a class but documents (and accepts) a plain object.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    { bufferLogs: true },
  );
  app.useLogger(app.get(Logger));
  // JSON-only API: nothing may render or frame it.
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  // Only the web app may call the API with credentials (the refresh cookie).
  await app.register(fastifyCors, {
    origin: [options.env.APP_URL],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['authorization', 'content-type', 'idempotency-key', 'x-request-id'],
    exposedHeaders: ['x-request-id', 'retry-after', 'idempotent-replayed'],
    maxAge: 600,
  });
  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, {
    limits: { fileSize: IMAGE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
  });
  // UTF-8 can take up to 4 bytes per character of the 64 Ki-character message limit.
  await app.register(fastifyWebsocket, { options: { maxPayload: MAX_MESSAGE_LENGTH * 4 } });
  app.enableShutdownHooks();

  const fastify = app.getHttpAdapter().getInstance();
  // LiveKit signs the raw webhook body, so keep it as text.
  fastify.addContentTypeParser(
    'application/webhook+json',
    { parseAs: 'string' },
    (_req, body, done) => {
      done(null, body);
    },
  );
  fastify.addHook('onSend', async (request, reply) => {
    void reply.header(REQUEST_ID_HEADER, request.id);
  });

  const metrics = app.get<Metrics>(METRICS);
  fastify.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unmatched';
    if (route === '/metrics') return;
    metrics.httpDuration.observe(
      { method: request.method, route, status: statusClass(reply.statusCode) },
      reply.elapsedTime / 1000,
    );
  });
  // Scraped by Prometheus with a bearer token; closed in production without one.
  fastify.get('/metrics', async (request, reply) => {
    const token = options.env.METRICS_TOKEN;
    const open = token === undefined && options.env.NODE_ENV !== 'production';
    if (!open && request.headers.authorization !== `Bearer ${token ?? ''}`) {
      return reply.code(404).send();
    }
    const { contentType, body } = await metrics.render();
    return reply.type(contentType).send(body);
  });

  app.get(RealtimeGateway).attach(fastify);
  serveFiles(fastify, app.get<Storage>(STORAGE));

  await app.init();
  await fastify.ready();
  return app;
}
