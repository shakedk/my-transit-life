// HTTP security headers for every response (next.config.ts applies them to all paths).
//
// The Content Security Policy allows our own origin (pages, scripts, our /api routes, the
// transit-braid worker and its .wasm) plus the map tile hosts, and nothing else:
//   - OpenFreeMap (MapLibre street background, keyless)
//   - Mapbox (only used when a token is set, but allowed always: the policy is static)
// The browser never calls Transitland: our /api routes do, on the server.

/** Hosts the map libraries fetch styles, tiles, glyphs and sprites from. */
export const MAP_HOSTS: readonly string[] = [
  'https://tiles.openfreemap.org',
  'https://api.mapbox.com',
  'https://*.tiles.mapbox.com',
  'https://events.mapbox.com',
];

export interface HeaderOptions {
  /** `next dev`: React's dev build needs eval for its error overlay and stack traces. */
  dev: boolean;
}

/** The Content-Security-Policy header value. */
export function contentSecurityPolicy({ dev }: HeaderOptions): string {
  const maps = MAP_HOSTS.join(' ');
  const directives: Record<string, string> = {
    'default-src': "'self'",
    // 'unsafe-inline': Next's inline bootstrap scripts (no nonce: pages stay static).
    // 'wasm-unsafe-eval': transit-braid compiles its WebAssembly (verified: without it, no lines).
    'script-src': `'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
    // React style props and the map libraries' injected styles.
    'style-src': "'self' 'unsafe-inline'",
    'img-src': `'self' data: blob: ${maps}`,
    'font-src': "'self'",
    'connect-src': `'self' ${maps}`,
    // transit-braid's worker is same-origin; MapLibre and Mapbox start blob: workers.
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

/** Every security header, in the shape next.config.ts `headers()` wants. */
export function securityHeaders(options: HeaderOptions): { key: string; value: string }[] {
  const headers = [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(options) },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // Cross-origin requests (map tiles) get the origin only: Mapbox URL-restricted tokens need it.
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
