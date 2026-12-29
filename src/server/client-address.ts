// Who is asking, for the per-client rate limits. Only addresses that a proxy WE trust wrote are
// used: a client can send any X-Forwarded-For it likes, so its first hop proves nothing.
//
// Deployment assumption (set TRUST_PROXY to match; docs/v2/notes/fix-security.md):
//   - `vercel` (the default when VERCEL=1): Vercel's edge overwrites `x-vercel-forwarded-for`
//     and `x-real-ip` with the address it saw, so those are used.
//   - `1`, `2`, … (a number of hops): the app runs behind that many proxies of ours (nginx,
//     a load balancer), each APPENDING the address it saw to X-Forwarded-For. The hop that many
//     places from the right is the one our outermost proxy wrote; anything left of it came from
//     the client.
//   - `none` (the default elsewhere, e.g. `next start` on a laptop): no proxy. A Next route
//     handler cannot see the socket's address, and Next keeps a client-sent X-Forwarded-For, so
//     no header can be trusted: every request is SHARED_CLIENT, and the per-client limits are
//     off (one bucket for all would let one script block every user). Only everyone's limits
//     apply: put the app behind a proxy and set TRUST_PROXY for a public server.
//
// IPv6 clients are grouped by /64: one home or server usually gets a whole /64, so keying by the
// full address would let it rotate through 2^64 fresh buckets.

import { isIPv4, isIPv6 } from 'node:net';

export type TrustProxy = { kind: 'vercel' } | { kind: 'hops'; hops: number } | { kind: 'none' };

/**
 * The key for requests whose address we cannot tell (no proxy, or a malformed header). The API
 * gives these no per-client limits (api.ts).
 */
export const SHARED_CLIENT = 'shared';

/** Most hops a TRUST_PROXY number may name. */
export const MAX_HOPS = 10;

/** TRUST_PROXY (and VERCEL) from the environment; unknown values fall back to `none`. */
export function trustProxyFromEnv(env: Record<string, string | undefined>): TrustProxy {
  const value = env['TRUST_PROXY']?.trim().toLowerCase();
  if (value === 'vercel') return { kind: 'vercel' };
  if (value === 'none') return { kind: 'none' };
  if (value && /^[0-9]+$/u.test(value)) {
    const hops = Number(value);
    return hops >= 1 && hops <= MAX_HOPS ? { kind: 'hops', hops } : { kind: 'none' };
  }
  return env['VERCEL'] === '1' ? { kind: 'vercel' } : { kind: 'none' };
}

/** "1.2.3.4:80" → "1.2.3.4", "[::1]:443" → "::1", "fe80::1%eth0" → "fe80::1". */
function stripPortAndZone(raw: string): string {
  let text = raw.trim();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/u.exec(text);
  if (bracketed) text = bracketed[1]!;
  else if (/^[0-9.]+:\d+$/u.test(text)) text = text.slice(0, text.lastIndexOf(':'));
  const zone = text.indexOf('%');
  return zone >= 0 ? text.slice(0, zone) : text;
}

/** An IPv6 address as its 8 groups (numbers), embedded IPv4 tails included. */
function ipv6Groups(address: string): number[] {
  let text = address.toLowerCase();
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/u.exec(text);
  if (v4) {
    const [a = 0, b = 0, c = 0, d = 0] = v4[1]!.split('.').map(Number);
    const hi = ((a << 8) | b).toString(16);
    const lo = ((c << 8) | d).toString(16);
    text = `${text.slice(0, -v4[1]!.length)}${hi}:${lo}`;
  }
  const [head = '', tail] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros =
    tail === undefined ? [] : Array.from({ length: 8 - left.length - right.length }, () => '0');
  return [...left, ...zeros, ...right].map((group) => Number.parseInt(group, 16));
}

/**
 * The rate-limit key for an address: an IPv4 address as is, an IPv6 address as its /64
 * ("2001:db8:1:2::/64"; IPv4-mapped ones as their IPv4), or null when it is not an address.
 */
export function addressKey(raw: string): string | null {
  const address = stripPortAndZone(raw);
  if (isIPv4(address)) return address.split('.').map(Number).join('.');
  if (!isIPv6(address)) return null;
  const groups = ipv6Groups(address);
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (mapped) {
    const [hi = 0, lo = 0] = groups.slice(6);
    return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join('.');
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(':')}::/64`;
}

/** The comma-separated entries of a header, trimmed, empty ones dropped. */
function hopsOf(header: string | null): string[] {
  return (header ?? '')
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean);
}

/** The rate-limit key for a request's client, under the given proxy trust. */
export function clientKey(request: Request, trust: TrustProxy): string {
  let candidate: string | undefined;
  if (trust.kind === 'vercel') {
    candidate =
      hopsOf(request.headers.get('x-vercel-forwarded-for'))[0] ??
      hopsOf(request.headers.get('x-real-ip'))[0];
  } else if (trust.kind === 'hops') {
    const hops = hopsOf(request.headers.get('x-forwarded-for'));
    // Fewer hops than proxies: the request did not come through all of them.
    candidate = hops.length >= trust.hops ? hops[hops.length - trust.hops] : undefined;
  }
  if (candidate === undefined) return SHARED_CLIENT;
  return addressKey(candidate.slice(0, 100)) ?? SHARED_CLIENT;
}
