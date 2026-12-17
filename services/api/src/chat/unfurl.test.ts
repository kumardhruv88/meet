import type { LookupAddress, lookup as dnsLookup } from 'node:dns';
import { MockAgent } from 'undici';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../kv.js';
import { firstLink, parsePreview, unfurl } from './unfurl.js';

describe('firstLink', () => {
  it('finds the first http(s) link without trailing punctuation', () => {
    expect(firstLink('see https://example.com/a?b=1). nice')).toBe('https://example.com/a?b=1');
    expect(firstLink('no links, javascript:alert(1) or ftp://x')).toBeNull();
  });
});

describe('parsePreview', () => {
  it('reads OpenGraph first, then twitter and <title>', () => {
    const html = `<head>
      <meta property="og:title" content="Dune &amp; Friends">
      <meta name="description" content="  A   desert  &#x26; spice ">
      <meta property="og:image" content="/poster.jpg">
      <meta property="og:site_name" content='Films'>
      <title>Ignored</title></head>`;
    expect(parsePreview(html, 'https://films.example/dune')).toEqual({
      url: 'https://films.example/dune',
      title: 'Dune & Friends',
      description: 'A desert & spice',
      image: 'https://films.example/poster.jpg',
      siteName: 'Films',
    });
    expect(parsePreview('<title>Only a title</title>', 'https://x.example/')?.title).toBe(
      'Only a title',
    );
  });

  it('drops non-https images and pages without a title', () => {
    const html = `<meta name="twitter:title" content="T"><meta property="og:image" content="http://x/i.png">`;
    expect(parsePreview(html, 'http://x.example/')?.image).toBeNull();
    expect(parsePreview('<p>nothing</p>', 'https://x.example/')).toBeNull();
  });
});

describe('unfurl', () => {
  const privateDns = ((_h: string, _o: unknown, cb: (e: null, a: LookupAddress[]) => void) => {
    cb(null, [{ address: '10.0.0.1', family: 4 }]);
  }) as unknown as typeof dnsLookup;

  it('gives no preview for private hosts, and caches that answer', async () => {
    const kv = memoryStore();
    const deps = { kv, safeFetchOptions: { lookup: privateDns } };
    expect(await unfurl('http://intranet.example/', deps)).toBeNull();
    expect(await kv.get('unfurl:http://intranet.example/')).toBe('null');
    expect(await unfurl('http://127.0.0.1/', deps)).toBeNull();
  });

  it('skips links Safe Browsing flags, and fails open when it errors', async () => {
    const kv = memoryStore();
    const flagged = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ matches: [{ threatType: 'MALWARE' }] }))),
    );
    const deps = {
      kv,
      safeBrowsingKey: 'k',
      fetchFn: flagged,
      safeFetchOptions: { lookup: privateDns },
    };
    expect(await unfurl('https://bad.example/', deps)).toBeNull();
    expect(flagged).toHaveBeenCalledOnce();

    const broken = vi.fn(() => Promise.reject(new Error('down')));
    expect(await unfurl('https://other.example/', { ...deps, fetchFn: broken })).toBeNull();
    expect(broken).toHaveBeenCalledOnce();
  });

  it('returns a cached preview without fetching', async () => {
    const kv = memoryStore();
    const preview = {
      url: 'https://a.example/',
      title: 'A',
      description: null,
      image: null,
      siteName: null,
    };
    await kv.set('unfurl:https://a.example/', JSON.stringify(preview), 60);
    expect(await unfurl('https://a.example/', { kv })).toEqual(preview);
  });

  it('fetches HTML pages and ignores other content', async () => {
    const agent = new MockAgent();
    agent.disableNetConnect();
    const site = agent.get('https://films.example');
    site
      .intercept({ path: '/dune' })
      .reply(200, '<title>Dune</title>', { headers: { 'content-type': 'text/html' } });
    site
      .intercept({ path: '/file' })
      .reply(200, '<title>x</title>', { headers: { 'content-type': 'application/pdf' } });
    const deps = { kv: memoryStore(), safeFetchOptions: { dispatcher: agent } };
    expect((await unfurl('https://films.example/dune', deps))?.title).toBe('Dune');
    expect(await unfurl('https://films.example/file', deps)).toBeNull();
    await agent.close();
  });
});
