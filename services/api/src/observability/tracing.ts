import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

type Instrumentations = ConstructorParameters<typeof NodeSDK>[0] extends infer O
  ? O extends { instrumentations?: infer I }
    ? I
    : never
  : never;

/** HTTP (incoming and outgoing), Postgres and Redis spans; health probes skipped. */
export function getNodeAutoInstrumentations(): Instrumentations {
  return [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (req) =>
        req.url?.startsWith('/health') === true || req.url === '/metrics',
    }),
    new PgInstrumentation({ enhancedDatabaseReporting: false }),
    new IORedisInstrumentation(),
  ];
}

/** Starts the OTel SDK exporting to an OTLP/HTTP collector (Tempo, Grafana Cloud…). */
export function startTracing(endpoint: string, instrumentations: Instrumentations): NodeSDK {
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: 'watchalong-api',
      [ATTR_SERVICE_VERSION]: process.env.GIT_SHA ?? 'dev',
    }),
    traceExporter: new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }),
    instrumentations,
  });
  sdk.start();
  const stop = (): void => {
    void sdk.shutdown();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  return sdk;
}
