/**
 * Browser error reporting. Sentry loads lazily and only when
 * NEXT_PUBLIC_SENTRY_DSN is set, so it costs nothing otherwise.
 */
import type * as SentryBrowser from '@sentry/browser';

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

type SentryModule = typeof SentryBrowser;
let sentry: Promise<SentryModule | null> | null = null;

export function startMonitoring(): Promise<SentryModule | null> {
  if (DSN === undefined || DSN === '' || typeof window === 'undefined')
    return Promise.resolve(null);
  sentry ??= import('@sentry/browser').then((Sentry) => {
    Sentry.init({
      dsn: DSN,
      environment: process.env.NODE_ENV,
      // Errors only; QoE goes to our own /v1/telemetry endpoint.
      tracesSampleRate: 0,
      // Strip query strings: room links and invite codes must not leave the browser.
      beforeSend(event) {
        const url = event.request?.url;
        if (event.request !== undefined && url !== undefined) {
          event.request.url = url.split('?')[0] ?? url;
        }
        return event;
      },
    });
    return Sentry;
  });
  return sentry;
}

export function reportError(error: unknown): void {
  void startMonitoring().then((Sentry) => Sentry?.captureException(error));
}
