import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, MAP_HOSTS, securityHeaders } from './headers';

/** The CSP as a map from directive name to its sources. */
function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp.split(';').map((part) => {
      const [name = '', ...sources] = part.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

describe('contentSecurityPolicy', () => {
  const prod = directives(contentSecurityPolicy({ dev: false }));

  it('forbids framing, plugins and other origins by default', () => {
    expect(prod.get('frame-ancestors')).toEqual(["'none'"]);
    expect(prod.get('object-src')).toEqual(["'none'"]);
    expect(prod.get('default-src')).toEqual(["'self'"]);
    expect(prod.get('base-uri')).toEqual(["'self'"]);
  });

  it('lets transit-braid compile WebAssembly, but never allows eval in production', () => {
    expect(prod.get('script-src')).toContain("'wasm-unsafe-eval'");
    expect(prod.get('script-src')).not.toContain("'unsafe-eval'");
    expect(directives(contentSecurityPolicy({ dev: true })).get('script-src')).toContain(
      "'unsafe-eval'",
    );
  });

  it('allows only our origin and the map hosts to be fetched', () => {
    expect(prod.get('connect-src')).toEqual(["'self'", ...MAP_HOSTS]);
    expect(MAP_HOSTS.every((host) => host.startsWith('https://'))).toBe(true);
    expect(prod.get('connect-src')?.join(' ')).not.toMatch(/transit\.land/);
  });

  it('allows the map libraries their blob: workers', () => {
    expect(prod.get('worker-src')).toEqual(["'self'", 'blob:']);
  });
});

describe('securityHeaders', () => {
  it('sends nosniff, a referrer policy and no framing', () => {
    const headers = new Map(securityHeaders({ dev: false }).map((h) => [h.key, h.value]));
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('Strict-Transport-Security')).toMatch(/^max-age=/);
  });

  it('skips HSTS in development (plain http on localhost)', () => {
    const keys = securityHeaders({ dev: true }).map((h) => h.key);
    expect(keys).not.toContain('Strict-Transport-Security');
  });
});
