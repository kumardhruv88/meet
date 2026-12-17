import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { Agent, fetch as undiciFetch, type Dispatcher } from 'undici';

/**
 * Outbound fetch for user-supplied URLs (link previews), safe against SSRF
 * (docs/09 §2, docs/12):
 * - http(s) only, standard ports only, no credentials in the URL
 * - every address a name resolves to must be public; the check runs inside the
 *   socket's DNS lookup, so it also holds for redirects and DNS rebinding
 * - redirects followed by hand (max 3), each one re-validated
 * - hard timeout and response size cap
 */

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
] as const)
  blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96], // NAT64 can reach IPv4 internals
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const)
  blocked.addSubnet(net, prefix, 'ipv6');

/** True for loopback, private, link-local, reserved and similar addresses. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family !== 6) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped !== undefined) return blocked.check(mapped, 'ipv4');
  return blocked.check(address, 'ipv6');
}

export class UnsafeUrlError extends Error {
  constructor(reason: string) {
    super(`Refused to fetch: ${reason}`);
    this.name = 'UnsafeUrlError';
  }
}

type Lookup = typeof dnsLookup;

/** A DNS lookup that fails when any resolved address is not public. */
export function guardedLookup(lookup: Lookup): Lookup {
  return ((hostname: string, options: unknown, callback: unknown) => {
    const cb = (typeof options === 'function' ? options : callback) as (
      err: Error | null,
      address: string | LookupAddress[],
      family?: number,
    ) => void;
    const opts = typeof options === 'object' && options !== null ? options : {};
    lookup(hostname, { ...opts, all: true }, (err, addresses: LookupAddress[]) => {
      if (err !== null) {
        cb(err, []);
        return;
      }
      const bad = addresses.find((a) => isPrivateAddress(a.address));
      if (addresses.length === 0 || bad !== undefined) {
        cb(new UnsafeUrlError(`${hostname} resolves to a private address`), []);
        return;
      }
      if ((opts as { all?: boolean }).all === true) cb(null, addresses);
      else cb(null, addresses[0]?.address ?? '', addresses[0]?.family);
    });
  }) as Lookup;
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  accept?: string;
  /** For tests: resolve names differently. */
  lookup?: Lookup;
  /**
   * For tests only: a transport that skips the network (and with it the DNS
   * guard). The URL checks and redirect re-validation still apply.
   */
  dispatcher?: Dispatcher;
}

export interface SafeResponse {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

function checkUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('not a URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new UnsafeUrlError('only http and https are allowed');
  if (url.username !== '' || url.password !== '') throw new UnsafeUrlError('credentials in URL');
  if (url.port !== '' && url.port !== '80' && url.port !== '443')
    throw new UnsafeUrlError('non-standard port');
  // A literal IP never goes through DNS, so check it here.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) !== 0 && isPrivateAddress(host)) throw new UnsafeUrlError('private address');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal'))
    throw new UnsafeUrlError('local host name');
  return url;
}

export async function safeFetch(
  raw: string,
  options: SafeFetchOptions = {},
): Promise<SafeResponse> {
  const { timeoutMs = 2_000, maxBytes = 512 * 1024, maxRedirects = 3 } = options;
  let own: Agent | undefined;
  const dispatcher: Dispatcher =
    options.dispatcher ??
    (own = new Agent({
      connect: { lookup: guardedLookup(options.lookup ?? dnsLookup), timeout: timeoutMs },
      headersTimeout: timeoutMs,
      bodyTimeout: timeoutMs,
    }));
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    let url = checkUrl(raw);
    for (let hop = 0; ; hop++) {
      const res = await undiciFetch(url, {
        dispatcher,
        signal,
        redirect: 'manual',
        headers: {
          accept: options.accept ?? 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'user-agent': 'WatchAlongBot/1.0 (+link preview)',
        },
      });
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location !== null) {
        await res.body?.cancel();
        if (hop >= maxRedirects) throw new UnsafeUrlError('too many redirects');
        url = checkUrl(new URL(location, url));
        continue;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      if (res.body !== null) {
        for await (const chunk of res.body) {
          const buf = Buffer.from(chunk as Uint8Array);
          size += buf.length;
          if (size > maxBytes) {
            chunks.push(buf.subarray(0, buf.length - (size - maxBytes)));
            break;
          }
          chunks.push(buf);
        }
      }
      return {
        url: url.toString(),
        status: res.status,
        contentType: res.headers.get('content-type') ?? '',
        body: Buffer.concat(chunks),
      };
    }
  } finally {
    void own?.destroy().catch(() => undefined);
  }
}
