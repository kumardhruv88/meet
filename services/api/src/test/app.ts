import { Body, Controller, Get, Module, Post, Req } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { loadEnv } from '@watchalong/config';
import { problem } from '@watchalong/protocol';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ProblemException } from '../common/problem.filter.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { createApp } from '../create-app.js';
import type { ReadinessCheck } from '../health/readiness.js';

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

export function createTestApp(readinessChecks: readonly ReadinessCheck[] = [], env: Env = testEnv) {
  return createApp({ env, readinessChecks, imports: [ProbeModule] });
}
