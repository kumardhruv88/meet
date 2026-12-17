import 'reflect-metadata';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyWebsocket from '@fastify/websocket';
import { MAX_MESSAGE_LENGTH } from '@watchalong/protocol';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule, type AppModuleOptions } from './app.module.js';
import { REQUEST_ID_HEADER, generateRequestId } from './common/request-id.js';
import { RealtimeGateway } from './realtime/gateway.js';

/** Request bodies above this are rejected with 413 (uploads use presigned URLs). */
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
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['authorization', 'content-type', 'idempotency-key', 'x-request-id'],
    exposedHeaders: ['x-request-id', 'retry-after', 'idempotent-replayed'],
    maxAge: 600,
  });
  await app.register(fastifyCookie);
  // UTF-8 can take up to 4 bytes per character of the 64 Ki-character message limit.
  await app.register(fastifyWebsocket, { options: { maxPayload: MAX_MESSAGE_LENGTH * 4 } });
  app.enableShutdownHooks();

  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('onSend', async (request, reply) => {
    void reply.header(REQUEST_ID_HEADER, request.id);
  });

  app.get(RealtimeGateway).attach(fastify);

  await app.init();
  await fastify.ready();
  return app;
}
