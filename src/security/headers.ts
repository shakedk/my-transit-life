// HTTP security headers.
//
// The Content Security Policy allows our own origin (pages, scripts, our /api routes, the
// transit-braid worker and its .wasm) plus the map tile hosts, and nothing else:
//   - OpenFreeMap (MapLibre street background, keyless)
// and Cloud Storage for the shop's print file upload (a signed link to our own bucket).
// The browser never calls Transitland: our /api routes do, on the server.
//
// Inline scripts: none run without this request's nonce. src/proxy.ts makes a fresh nonce for
// every request and sends the policy with it; Next reads the nonce from the request's policy and
// puts it on its own inline bootstrap scripts. That needs pages rendered per request (the root
// layout opts in); static files keep a policy with no inline scripts at all (next.config.ts).

/** Hosts the map libraries fetch styles, tiles, glyphs and sprites from. */
export const MAP_HOSTS: readonly string[] = ['https://tiles.openfreemap.org'];

/** Where the browser uploads a print file: our bucket, through a signed link (cloud-files.ts). */
export const UPLOAD_HOSTS: readonly string[] = ['https://storage.googleapis.com'];

export interface CspOptions {
  /** `next dev`: React's dev build needs eval for its error overlay and stack traces. */
  dev: boolean;
  /**
   * This request's nonce: inline scripts carrying it may run. Null for responses that are not
   * pages (static files, workers): no inline script may run there.
   */
  nonce: string | null;
}

/** A fresh nonce: 128 random bits, base64. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCodePoint(...bytes));
}

/** The Content-Security-Policy header value. */
export function contentSecurityPolicy({ dev, nonce }: CspOptions): string {
  const maps = MAP_HOSTS.join(' ');
  const scripts = [
    "'self'",
    // Next's inline bootstrap scripts carry the nonce; no other inline script runs.
    ...(nonce ? [`'nonce-${nonce}'`] : []),
    // transit-braid compiles its WebAssembly (verified: without it, no lines).
    "'wasm-unsafe-eval'",
    ...(dev ? ["'unsafe-eval'"] : []),
  ];
  const directives: Record<string, string> = {
    'default-src': "'self'",
    'script-src': scripts.join(' '),
    // React style props and the map libraries' injected styles (not scripts: no XSS from here).
    'style-src': "'self' 'unsafe-inline'",
    'img-src': `'self' data: blob: ${maps}`,
    'font-src': "'self'",
    'connect-src': `'self' ${maps} ${UPLOAD_HOSTS.join(' ')}`,
    // transit-braid's worker is same-origin; MapLibre starts blob: workers.
    'worker-src': "'self' blob:",
    'child-src': "'self' blob:",
    'frame-src': "'none'",
    'object-src': "'none'",
    'base-uri': "'self'",
    'form-action': "'self'",
    'frame-ancestors': "'none'",
    'manifest-src': "'self'",
  };
  return Object.entries(directives)
    .map(([name, value]) => `${name} ${value}`)
    .join('; ');
}

export interface HeaderOptions {
  dev: boolean;
}

/**
 * Every security header except the CSP, in the shape next.config.ts `headers()` wants. The CSP
 * comes from src/proxy.ts (pages, with a nonce) or next.config.ts (static files, without one).
 */
export function securityHeaders(options: HeaderOptions): { key: string; value: string }[] {
  const headers = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // Cross-origin requests (map tiles) get the origin only, never the page's path.
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    },
  ];
  if (!options.dev) {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains',
    });
  }
  return headers;
}
