import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../auth/guards.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Metrics } from '../observability/metrics.js';
import { METRICS } from '../tokens.js';

const ratio = z.number().min(0).max(1);
const QoeBody = z
  .object({
    /** `content` is the shared screen or film; `call` is cameras and mics. */
    kind: z.enum(['content', 'call']),
    freezeRatio: ratio.optional(),
    concealmentRatio: ratio.optional(),
    rttMs: z.number().min(0).max(10_000).optional(),
    driftMs: z.number().min(0).max(60_000).optional(),
  })
  .strict();
type QoeBody = z.infer<typeof QoeBody>;

/** Client quality-of-experience digests (docs/05 §8), folded into histograms. */
@Controller('v1/telemetry')
@UseGuards(AuthGuard)
export class TelemetryController {
  constructor(@Inject(METRICS) private readonly metrics: Metrics) {}

  @Post('qoe')
  @HttpCode(204)
  @RateLimit({ scope: 'telemetry', limit: 10, windowSeconds: 60, by: 'user' })
  qoe(@Body(new ZodValidationPipe(QoeBody)) body: QoeBody): void {
    const { kind } = body;
    if (body.freezeRatio !== undefined)
      this.metrics.qoeFreezeRate.observe({ kind }, body.freezeRatio);
    if (body.concealmentRatio !== undefined)
      this.metrics.qoeConcealment.observe({ kind }, body.concealmentRatio);
    if (body.rttMs !== undefined) this.metrics.qoeRtt.observe(body.rttMs / 1000);
    if (body.driftMs !== undefined) this.metrics.qoeSyncDrift.observe(body.driftMs / 1000);
  }
}
