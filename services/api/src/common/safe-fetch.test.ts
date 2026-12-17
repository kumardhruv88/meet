import { createServer, type Server } from 'node:http';
import type { LookupAddress, lookup as dnsLookup } from 'node:dns';
import { MockAgent } from 'undici';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guardedLookup, isPrivateAddress, safeFetch, UnsafeUrlError } from './safe-fetch.js';

/** A resolver that answers every name with the given addresses. */
function resolveTo(...addresses: string[]): typeof dnsLookup {
  return ((_host: string, _opts: unknown, cb: (e: null, a: LookupAddress[]) => void) => {
    cb(
      null,
      addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    );
  }) as unknown as typeof dnsLookup;
}

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '64:ff9b::a00:1',
    'not-an-ip',
  ])('blocks %s', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8'])(
    'allows %s',
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );
});

describe('safeFetch', () => {
  let server: Server;
  let port: number;
  let hits = 0;
  beforeAll(async () => {
    server = createServer((_req, res) => {
      hits++;
      res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Internal</title>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => {
    server.close();
  });

  it.each([
    ['file:///etc/passwd', 'only http and https'],
    ['ftp://example.com/', 'only http and https'],
    ['http://user:pw@example.com/', 'credentials'],
    ['http://example.com:8080/', 'non-standard port'],
    ['http://127.0.0.1/', 'private address'],
    ['http://[::1]/', 'private address'],
    ['http://169.254.169.254/latest/meta-data', 'private address'],
    ['http://localhost/', 'local host name'],
    ['http://metadata.google.internal/', 'local host name'],
    ['not a url', 'not a URL'],
  ])('refuses %s', async (url, reason) => {
    await expect(safeFetch(url)).rejects.toThrow(reason);
  });

  it('refuses names that resolve to private addresses (DNS rebinding included)', async () => {
    await expect(
      safeFetch('http://evil.example/', { lookup: resolveTo('10.0.0.5') }),
    ).rejects.toThrow();
    // One bad address among good ones is enough to refuse.
    await expect(
      safeFetch('http://evil.example/', { lookup: resolveTo('8.8.8.8', '127.0.0.1') }),
    ).rejects.toThrow();
  });

  it('never reaches a server on a private address, even one that is listening', async () => {
    // The test server listens on loopback: the guarded lookup must refuse it.
    await expect(
      safeFetch(`http://local.test:${String(port)}/`, { lookup: resolveTo('127.0.0.1') }),
    ).rejects.toThrow('non-standard port');
    await expect(
      safeFetch('http://local.test/', { lookup: resolveTo('127.0.0.1'), timeoutMs: 1_000 }),
    ).rejects.toThrow();
    expect(hits).toBe(0);
  });

  it('UnsafeUrlError names the reason', () => {
    expect(new UnsafeUrlError('x').message).toBe('Refused to fetch: x');
  });

  it('reads the body up to the cap and follows safe redirects', async () => {
    const agent = new MockAgent();
    agent.disableNetConnect();
    const site = agent.get('https://films.example');
    site.intercept({ path: '/old' }).reply(301, '', { headers: { location: '/new' } });
    site
      .intercept({ path: '/new' })
      .reply(200, 'x'.repeat(5000), { headers: { 'content-type': 'text/html' } });
    const res = await safeFetch('https://films.example/old', { dispatcher: agent, maxBytes: 1000 });
    expect(res).toMatchObject({
      url: 'https://films.example/new',
      status: 200,
      contentType: 'text/html',
    });
    expect(res.body.length).toBe(1000);
    await agent.close();
  });

  it('re-checks every redirect and caps how many it follows', async () => {
    const agent = new MockAgent();
    agent.disableNetConnect();
    const site = agent.get('https://films.example');
    site
      .intercept({ path: '/meta' })
      .reply(302, '', { headers: { location: 'http://169.254.169.254/latest' } });
    await expect(safeFetch('https://films.example/meta', { dispatcher: agent })).rejects.toThrow(
      'private address',
    );
    site
      .intercept({ path: '/loop' })
      .reply(302, '', { headers: { location: '/loop' } })
      .times(5);
    await expect(
      safeFetch('https://films.example/loop', { dispatcher: agent, maxRedirects: 2 }),
    ).rejects.toThrow('too many redirects');
    await agent.close();
  });
});

describe('guardedLookup', () => {
  const run = (lookup: typeof dnsLookup, all: boolean) =>
    new Promise<{ err: Error | null; address: unknown }>((resolve) => {
      guardedLookup(lookup)('host.example', { all }, (err, address) => {
        resolve({ err, address });
      });
    });

  it('passes public answers through in either shape', async () => {
    expect(await run(resolveTo('8.8.8.8'), true)).toMatchObject({
      err: null,
      address: [{ address: '8.8.8.8' }],
    });
    expect(await run(resolveTo('8.8.8.8'), false)).toMatchObject({ err: null, address: '8.8.8.8' });
  });

  it('fails on private, empty or failed answers', async () => {
    expect((await run(resolveTo('10.0.0.1'), false)).err).toBeInstanceOf(UnsafeUrlError);
    expect((await run(resolveTo(), true)).err).toBeInstanceOf(UnsafeUrlError);
    const failing = ((_h: string, _o: unknown, cb: (e: Error) => void) => {
      cb(new Error('ENOTFOUND'));
    }) as unknown as typeof dnsLookup;
    expect((await run(failing, true)).err?.message).toBe('ENOTFOUND');
  });
});
