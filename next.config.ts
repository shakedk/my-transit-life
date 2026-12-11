import type { NextConfig } from 'next';
import { contentSecurityPolicy, securityHeaders } from './src/security/headers';

const dev = process.env['NODE_ENV'] !== 'production';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // No Next.js dev badge: it sat over the poster in dev screenshots. Build errors still show.
  devIndicators: false,
  // Next 16 can write AGENTS.md into the project on `next dev`: we keep our own docs.
  agentRules: false,
  experimental: { agentUpgrade: false },
  headers() {
    // Pages, API answers and public files get their policy (with a nonce) from src/proxy.ts.
    // Static build files, which the proxy skips, get one that allows no inline script; it also
    // governs the workers started from them (the braid and MapLibre workers).
    const fileCsp = {
      key: 'Content-Security-Policy',
      value: contentSecurityPolicy({ dev, nonce: null }),
    };
    return Promise.resolve([
      { source: '/:path*', headers: securityHeaders({ dev }) },
      { source: '/_next/static/:path*', headers: [fileCsp] },
      { source: '/_next/image', headers: [fileCsp] },
      { source: '/favicon.ico', headers: [fileCsp] },
    ]);
  },
};

export default config;
