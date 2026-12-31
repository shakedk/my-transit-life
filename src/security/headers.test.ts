import { describe, expect, it } from 'vitest';
import {
  contentSecurityPolicy,
  createNonce,
  MAP_HOSTS,
  securityHeaders,
  UPLOAD_HOSTS,
} from './headers';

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
  const page = directives(contentSecurityPolicy({ dev: false, nonce: 'abc123==' }));
  const file = directives(contentSecurityPolicy({ dev: false, nonce: null }));

  it('forbids framing, plugins and other origins by default', () => {
    for (const prod of [page, file]) {
      expect(prod.get('frame-ancestors')).toEqual(["'none'"]);
      expect(prod.get('object-src')).toEqual(["'none'"]);
      expect(prod.get('default-src')).toEqual(["'self'"]);
      expect(prod.get('base-uri')).toEqual(["'self'"]);
    }
  });

  it('runs only inline scripts that carry the nonce, and none in files', () => {
    expect(page.get('script-src')).toEqual(["'self'", "'nonce-abc123=='", "'wasm-unsafe-eval'"]);
    expect(file.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    for (const prod of [page, file]) {
      expect(prod.get('script-src')).not.toContain("'unsafe-inline'");
      expect(prod.get('script-src')).not.toContain("'unsafe-eval'");
    }
  });

  it('lets transit-braid compile WebAssembly; eval only in development', () => {
    const dev = directives(contentSecurityPolicy({ dev: true, nonce: 'n' }));
    expect(dev.get('script-src')).toContain("'unsafe-eval'");
    expect(dev.get('script-src')).toContain("'wasm-unsafe-eval'");
    expect(dev.get('script-src')).not.toContain("'unsafe-inline'");
  });

  it('allows only our origin and the map hosts to be fetched', () => {
    expect(page.get('connect-src')).toEqual(["'self'", ...MAP_HOSTS, ...UPLOAD_HOSTS]);
    expect(MAP_HOSTS.every((host) => host.startsWith('https://'))).toBe(true);
    expect(page.get('connect-src')?.join(' ')).not.toMatch(/transit\.land/);
  });

  it('allows the map libraries their blob: workers', () => {
    expect(page.get('worker-src')).toEqual(["'self'", 'blob:']);
    expect(file.get('worker-src')).toEqual(["'self'", 'blob:']);
  });
});

describe('createNonce', () => {
  it('is 128 random bits in base64, fresh every time', () => {
    const nonces = new Set(Array.from({ length: 100 }, () => createNonce()));
    expect(nonces.size).toBe(100);
    for (const nonce of nonces) {
      expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/u);
      expect(atob(nonce)).toHaveLength(16);
    }
  });
});

describe('securityHeaders', () => {
  it('sends nosniff, a referrer policy and no framing', () => {
    const headers = new Map(securityHeaders({ dev: false }).map((h) => [h.key, h.value]));
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('Strict-Transport-Security')).toMatch(/^max-age=/);
    // The CSP comes from the proxy (pages) or next.config.ts (files), never twice.
    expect(headers.has('Content-Security-Policy')).toBe(false);
  });

  it('skips HSTS in development (plain http on localhost)', () => {
    const keys = securityHeaders({ dev: true }).map((h) => h.key);
    expect(keys).not.toContain('Strict-Transport-Security');
  });
});
