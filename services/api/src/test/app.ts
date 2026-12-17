import {
  Body,
  Controller,
  Get,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { RoomsRepository, type Db } from '@watchalong/db';
import { loadEnv } from '@watchalong/config';
import { problem } from '@watchalong/protocol';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ProblemException } from '../common/problem.filter.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { createApp } from '../create-app.js';
import { memoryStore, type KeyValueStore } from '../kv.js';
import { memoryRoomBus, type RoomBus } from '../realtime/room-bus.js';
import type { Mail, Mailer } from '../mailer.js';
import type { FetchFn } from '../auth/oauth.js';
import type { ReadinessCheck } from '../health/readiness.js';
import { RecordingMediaAdmin, type MediaAdmin } from '../rooms/media-admin.js';
import { memoryStorage, type Storage } from '../storage/storage.js';

export const testEnv = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
  REDIS_URL: 'redis://localhost:6379',
});

const CreateThing = z.object({
  name: z.string().min(1).max(20),
  count: z.number().int().min(0).default(1),
});

/** Test-only routes that exercise validation and error mapping. */
@Controller('_test')
class ProbeController {
  constructor(@Inject(RoomsRepository) private readonly rooms: RoomsRepository) {}

  /** Proves the database module wiring end to end. */
  @Get('rooms/:slug')
  async room(@Param('slug') slug: string) {
    const room = await this.rooms.findBySlug(slug);
    if (room === null) throw new NotFoundException();
    return { name: room.name, slug: room.slug };
  }

  @Post('things')
  create(@Body(new ZodValidationPipe(CreateThing)) body: z.output<typeof CreateThing>) {
    return body;
  }

  @Get('ip')
  ip(@Req() request: FastifyRequest) {
    return { ip: request.ip };
  }

  @Get('boom')
  boom(): never {
    throw new Error('secret internal detail');
  }

  @Get('locked')
  locked(): never {
    throw new ProblemException(problem('ROOM_LOCKED', { detail: 'The host locked this room.' }));
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

/** Captures sent emails instead of delivering them. */
export class FakeMailer implements Mailer {
  readonly sent: Mail[] = [];
  send(mail: Mail): Promise<void> {
    this.sent.push(mail);
    return Promise.resolve();
  }
}

export interface TestDeps {
  kv?: KeyValueStore;
  mailer?: Mailer;
  fetch?: FetchFn;
  bus?: RoomBus;
  media?: MediaAdmin;
  storage?: Storage;
}

export function createTestApp(
  db: Db,
  readinessChecks: readonly ReadinessCheck[] = [],
  env: Env = testEnv,
  deps: TestDeps = {},
) {
  return createApp({
    env,
    db,
    kv: deps.kv ?? memoryStore(),
    mailer: deps.mailer ?? new FakeMailer(),
    bus: deps.bus ?? memoryRoomBus(),
    media: deps.media ?? new RecordingMediaAdmin(),
    storage: deps.storage ?? memoryStorage(`${env.API_URL}/v1/files`),
    ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
    readinessChecks,
    imports: [ProbeModule],
  });
}
