/** A dependency the API needs before it can serve traffic (database, Redis, ...). */
export interface ReadinessCheck {
  readonly name: string;
  /** Resolves when healthy; rejects (or ignores the signal and times out) when not. */
  check(signal: AbortSignal): Promise<void>;
}

export type CheckOutcome = 'ok' | 'fail' | 'timeout';

export interface ReadinessReport {
  ready: boolean;
  checks: Record<string, CheckOutcome>;
  /** Error messages for the server log only; never sent to clients. */
  errors: Record<string, string>;
}

/** Runs all checks concurrently, each bounded by `timeoutMs`. */
export async function runReadiness(
  checks: readonly ReadinessCheck[],
  timeoutMs: number,
): Promise<ReadinessReport> {
  const outcomes = await Promise.all(
    checks.map(async (c): Promise<[string, CheckOutcome, string?]> => {
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve('timeout');
        }, timeoutMs);
      });
      try {
        const result = await Promise.race([
          c.check(controller.signal).then(() => 'ok' as const),
          timeout,
        ]);
        return result === 'ok'
          ? [c.name, 'ok']
          : [c.name, 'timeout', `timed out after ${String(timeoutMs)} ms`];
      } catch (error) {
        return [c.name, 'fail', error instanceof Error ? error.message : String(error)];
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  const report: ReadinessReport = { ready: true, checks: {}, errors: {} };
  for (const [name, outcome, message] of outcomes) {
    report.checks[name] = outcome;
    if (outcome !== 'ok') {
      report.ready = false;
      report.errors[name] = message ?? outcome;
    }
  }
  return report;
}
