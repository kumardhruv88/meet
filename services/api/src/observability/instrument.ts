/**
 * Preloaded with `node --import` so instrumentations patch http, pg and ioredis
 * before the app imports them. Everything is off unless its env var is set.
 */
const otlp = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
const dsn = process.env.SENTRY_DSN;

if (otlp !== undefined && otlp !== '') {
  const { getNodeAutoInstrumentations, startTracing } = await import('./tracing.js');
  startTracing(otlp, getNodeAutoInstrumentations());
}

if (dsn !== undefined && dsn !== '') {
  const Sentry = await import('@sentry/node');
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? 'development',
    release: process.env.GIT_SHA,
    // Traces go to OTLP; Sentry only collects errors.
    tracesSampleRate: 0,
    enableOpenTelemetrySetup: otlp === undefined || otlp === '',
  });
}
