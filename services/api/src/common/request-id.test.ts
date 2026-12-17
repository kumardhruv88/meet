import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { generateRequestId } from './request-id.js';

function req(headers: IncomingMessage['headers']) {
  return { headers } as unknown as IncomingMessage & { id?: string };
}

describe('generateRequestId', () => {
  it('stores the ID on the raw request for pino-http', () => {
    const r = req({});
    const id = generateRequestId(r);
    expect(r.id).toBe(id);
  });

  it.each(['abcd1234', 'edge:01HZX-trace.9_x', 'a'.repeat(64)])('keeps safe ID %s', (id) => {
    expect(generateRequestId(req({ 'x-request-id': id }))).toBe(id);
  });

  it.each(['short', 'a'.repeat(65), 'has space 1234', 'line\nbreak-1234', '{"json":1}'])(
    'replaces unsafe ID %j',
    (id) => {
      expect(generateRequestId(req({ 'x-request-id': id }))).not.toBe(id);
    },
  );

  it('ignores repeated headers', () => {
    const r = req({});
    (r.headers as Record<string, unknown>)['x-request-id'] = ['abcd1234', 'efgh5678'];
    expect(generateRequestId(r)).not.toContain('abcd1234');
  });
});
