import type { NextConfig } from 'next';
import { securityHeaders } from './src/security/headers';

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
    return Promise.resolve([{ source: '/:path*', headers: securityHeaders({ dev }) }]);
  },
};

export default config;
