import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { REDACT_PATHS, loggerOptions } from './logger.js';

/** The pino-http options this app sets (the library's type is a wide union). */
interface HttpOptions {
  level: string;
  transport?: { target: string };
  autoLogging: { ignore: (req: { url: string }) => boolean };
  customLogLevel: (req: unknown, res: { statusCode: number }, err?: Error) => string;
}

function httpOptions(env: 'development' | 'test' | 'production'): HttpOptions {
  return loggerOptions({ NODE_ENV: env }).pinoHttp as unknown as HttpOptions;
}

describe('loggerOptions', () => {
  it('is silent in tests, info in production, debug + pretty in development', () => {
    expect(httpOptions('test')).toMatchObject({ level: 'silent' });
    expect(httpOptions('production')).toMatchObject({ level: 'info' });
    expect(httpOptions('production')).not.toHaveProperty('transport');
    expect(httpOptions('development')).toMatchObject({
      level: 'debug',
      transport: { target: 'pino-pretty' },
    });
  });

  it('skips auto-logging for health probes only', () => {
    const { ignore } = httpOptions('production').autoLogging;
    expect(ignore({ url: '/health' })).toBe(true);
    expect(ignore({ url: '/ready' })).toBe(true);
    expect(ignore({ url: '/rooms' })).toBe(false);
  });

  it('picks the level from the status code', () => {
    const level = httpOptions('production').customLogLevel;
    expect(level({}, { statusCode: 200 })).toBe('info');
    expect(level({}, { statusCode: 404 })).toBe('warn');
    expect(level({}, { statusCode: 503 })).toBe('error');
    expect(level({}, { statusCode: 200 }, new Error('x'))).toBe('error');
  });

  it('redacts credentials from logged requests', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const log = pino({ redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, sink);
    log.info({
      req: { headers: { authorization: 'Bearer abc', cookie: 'sid=1', 'x-api-key': 'k' } },
      res: { headers: { 'set-cookie': 'sid=2' } },
      body: { password: 'hunter2', token: 't', refreshToken: 'r' },
    });
    const out = lines.join('');
    for (const secret of ['Bearer abc', 'sid=1', '"k"', 'sid=2', 'hunter2', '"t"', '"r"']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('[redacted]');
  });
});
