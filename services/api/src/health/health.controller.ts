import { Controller, Get, Header, HttpCode, Inject, Logger, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { SkipRateLimit } from '../common/rate-limit.js';
import { READINESS_CHECKS } from '../tokens.js';
import { runReadiness, type CheckOutcome, type ReadinessCheck } from './readiness.js';

/** Per-check budget; the load balancer's probe timeout is longer than this. */
export const READINESS_TIMEOUT_MS = 2_000;

@Controller()
@SkipRateLimit()
export class HealthController {
  private readonly logger = new Logger('Readiness');
  private readonly startedAt = Date.now();

  constructor(@Inject(READINESS_CHECKS) private readonly checks: readonly ReadinessCheck[]) {}

  /** Liveness: the process is up and the event loop answers. No dependencies. */
  @Get('health')
  @Header('cache-control', 'no-store')
  health(): { status: 'ok'; uptimeSeconds: number } {
    return { status: 'ok', uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000) };
  }

  /** Readiness: every dependency answers. 503 takes the instance out of rotation. */
  @Get('ready')
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  async ready(
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ status: 'ready' | 'unavailable'; checks: Record<string, CheckOutcome> }> {
    const report = await runReadiness(this.checks, READINESS_TIMEOUT_MS);
    if (!report.ready) {
      this.logger.warn({ errors: report.errors }, 'Not ready');
      void reply.status(503);
    }
    return { status: report.ready ? 'ready' : 'unavailable', checks: report.checks };
  }
}
