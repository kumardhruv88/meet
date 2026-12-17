/**
 * Runs development health checks concurrently, each with a timeout, and
 * produces a readable report. Check details are sanitised so connection
 * credentials can never be printed.
 */

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface Check {
  readonly name: string;
  /** Required checks fail the run; optional ones only warn. */
  readonly required: boolean;
  /** Hint shown when the check does not pass. */
  readonly hint?: string;
  /** Resolves with a short detail string on success; throws on failure. */
  run(signal: AbortSignal): Promise<string>;
}

export interface CheckResult {
  readonly name: string;
  readonly status: CheckStatus;
  readonly detail: string;
  readonly hint?: string;
  readonly durationMs: number;
}

const CREDENTIALS_IN_URL = /(\/\/)[^/\s:@]+:[^/\s@]+@/g;

/** Removes `user:password@` from any URL inside a message. */
export function sanitize(message: string): string {
  return message.replace(CREDENTIALS_IN_URL, '$1***:***@');
}

export async function runChecks(
  checks: readonly Check[],
  {
    timeoutMs = 15_000,
    now = () => performance.now(),
  }: { timeoutMs?: number; now?: () => number } = {},
): Promise<CheckResult[]> {
  return Promise.all(
    checks.map(async (check): Promise<CheckResult> => {
      const controller = new AbortController();
      const started = now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`timed out after ${timeoutMs} ms`));
        }, timeoutMs);
      });
      try {
        const detail = await Promise.race([check.run(controller.signal), timeout]);
        return {
          name: check.name,
          status: 'ok',
          detail: sanitize(detail),
          durationMs: now() - started,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          name: check.name,
          status: check.required ? 'fail' : 'warn',
          detail: sanitize(message || 'unknown error'),
          ...(check.hint === undefined ? {} : { hint: check.hint }),
          durationMs: now() - started,
        };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}

const ICON: Record<CheckStatus, string> = { ok: '✔', warn: '!', fail: '✖' };

export function formatReport(results: readonly CheckResult[]): string {
  const width = Math.max(...results.map((r) => r.name.length), 0);
  const lines = results.map((r) => {
    const head = `${ICON[r.status]} ${r.name.padEnd(width)}  ${r.detail} (${Math.round(r.durationMs)} ms)`;
    return r.status === 'ok' || r.hint === undefined
      ? head
      : `${head}\n  ${' '.repeat(width)}  → ${r.hint}`;
  });
  const failed = results.filter((r) => r.status === 'fail').length;
  const warned = results.filter((r) => r.status === 'warn').length;
  const summary =
    failed > 0
      ? `${failed} required check(s) failed.`
      : warned > 0
        ? `All required checks passed (${warned} optional warning(s)).`
        : 'All checks passed.';
  return `${lines.join('\n')}\n\n${summary}`;
}

export function exitCode(results: readonly CheckResult[]): 0 | 1 {
  return results.some((r) => r.status === 'fail') ? 1 : 0;
}
