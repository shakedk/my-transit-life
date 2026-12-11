import { describe, expect, it } from 'vitest';
import { addressKey, clientKey, SHARED_CLIENT, trustProxyFromEnv } from './client-address';

const request = (headers: Record<string, string>) =>
  new Request('http://localhost/api/networks?search=bvg', { headers });

describe('addressKey', () => {
  it('keeps IPv4 addresses, without ports or leading zeros', () => {
    expect(addressKey('203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey(' 203.0.113.7:51234 ')).toBe('203.0.113.7');
  });

  it('groups IPv6 addresses by their /64', () => {
    const a = addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    const b = addressKey('2001:0db8:0001:0002:0000:0000:0000:0001');
    const c = addressKey('[2001:db8:1:2::ffff]:443');
    expect(a).toBe('2001:db8:1:2::/64');
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(addressKey('2001:db8:1:3::1')).not.toBe(a);
    expect(addressKey('::1')).toBe('0:0:0:0::/64');
    expect(addressKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
  });

  it('turns IPv4-mapped IPv6 addresses into their IPv4', () => {
    expect(addressKey('::ffff:198.51.100.4')).toBe('198.51.100.4');
    expect(addressKey('::ffff:c633:6404')).toBe('198.51.100.4');
  });

  it('refuses what is not an address', () => {
    for (const bad of [
      '',
      'unknown',
      'localhost',
      '999.1.1.1',
      '1.2.3',
      '1:2:3',
      'x'.repeat(5000),
    ]) {
      expect(addressKey(bad)).toBeNull();
    }
  });
});

describe('trustProxyFromEnv', () => {
  it('trusts Vercel on Vercel, nothing elsewhere, and hop counts when asked', () => {
    expect(trustProxyFromEnv({})).toEqual({ kind: 'none' });
    expect(trustProxyFromEnv({ VERCEL: '1' })).toEqual({ kind: 'vercel' });
    expect(trustProxyFromEnv({ TRUST_PROXY: 'vercel' })).toEqual({ kind: 'vercel' });
    expect(trustProxyFromEnv({ TRUST_PROXY: '2' })).toEqual({ kind: 'hops', hops: 2 });
    expect(trustProxyFromEnv({ TRUST_PROXY: 'none', VERCEL: '1' })).toEqual({ kind: 'none' });
  });

  it('falls back to no trust for values it does not understand', () => {
    for (const value of ['0', '-1', '99', 'yes', 'true', '1.5']) {
      expect(trustProxyFromEnv({ TRUST_PROXY: value })).toEqual({ kind: 'none' });
    }
  });
});

describe('clientKey', () => {
  it('without a proxy, trusts no header: everyone shares one bucket', () => {
    const none = { kind: 'none' } as const;
    expect(clientKey(request({}), none)).toBe(SHARED_CLIENT);
    expect(clientKey(request({ 'x-forwarded-for': '1.1.1.1' }), none)).toBe(SHARED_CLIENT);
    expect(clientKey(request({ 'x-real-ip': '2.2.2.2' }), none)).toBe(SHARED_CLIENT);
  });

  it('on Vercel, uses the edge-set headers, never a client-sent X-Forwarded-For hop', () => {
    const vercel = { kind: 'vercel' } as const;
    const spoofed = request({
      'x-forwarded-for': '6.6.6.6, 203.0.113.7',
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-real-ip': '203.0.113.7',
    });
    expect(clientKey(spoofed, vercel)).toBe('203.0.113.7');
    expect(clientKey(request({ 'x-real-ip': '198.51.100.1' }), vercel)).toBe('198.51.100.1');
    expect(clientKey(request({ 'x-forwarded-for': '6.6.6.6' }), vercel)).toBe(SHARED_CLIENT);
  });

  it('behind N proxies, takes the hop our outermost proxy appended', () => {
    const one = { kind: 'hops', hops: 1 } as const;
    // The client sent "6.6.6.6, 7.7.7.7"; our proxy appended the address it saw.
    const spoofed = request({ 'x-forwarded-for': '6.6.6.6, 7.7.7.7, 203.0.113.7' });
    expect(clientKey(spoofed, one)).toBe('203.0.113.7');
    const two = { kind: 'hops', hops: 2 } as const;
    expect(clientKey(spoofed, two)).toBe('7.7.7.7');
    // Fewer hops than proxies: it did not come through ours.
    expect(clientKey(request({ 'x-forwarded-for': '203.0.113.7' }), two)).toBe(SHARED_CLIENT);
    expect(clientKey(request({}), one)).toBe(SHARED_CLIENT);
  });

  it('gives a rotating spoofer one bucket, and an IPv6 host one bucket per /64', () => {
    const one = { kind: 'hops', hops: 1 } as const;
    const keys = new Set(
      Array.from({ length: 50 }, (_, i) =>
        clientKey(request({ 'x-forwarded-for': `10.0.0.${i}, 203.0.113.7` }), one),
      ),
    );
    expect([...keys]).toEqual(['203.0.113.7']);
    const v6 = new Set(
      Array.from({ length: 50 }, (_, i) =>
        clientKey(request({ 'x-forwarded-for': `2001:db8:aa:bb:${i.toString(16)}::1` }), one),
      ),
    );
    expect([...v6]).toEqual(['2001:db8:aa:bb::/64']);
  });

  it('puts a garbage trusted header in the shared bucket, not a bucket of its own', () => {
    const vercel = { kind: 'vercel' } as const;
    expect(clientKey(request({ 'x-vercel-forwarded-for': 'not-an-ip' }), vercel)).toBe(
      SHARED_CLIENT,
    );
  });
});
