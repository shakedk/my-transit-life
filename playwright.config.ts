import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

// End-to-end tests: start the production build (`pnpm build` first; `pnpm check` does) and
// check it in a real Chromium. They use the bundled sample data and the plain background, so
// they need no network and no keys.
// E2E_PORT lets several checkouts run e2e at the same time without sharing a server. A server
// already on the port is reused outside CI: start it with TRANSIT_LIFE_DEV_PAGES=1, or the dev
// pages the map and export specs use answer 404.
const port = Number(process.env['E2E_PORT'] ?? 3100);
const url = `http://localhost:${port}`;

const config: PlaywrightTestConfig = defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: url,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // SwiftShader = software WebGL, so maps render on CI machines without a GPU.
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { args: ['--enable-unsafe-swiftshader'] },
      },
    },
  ],
  webServer: {
    command: `pnpm exec next start --port ${port}`,
    // The dev pages (/dev/poster, /dev/export) are off in production builds; e2e drives them.
    // The shop is on with its fake providers (nothing is charged), so e2e/shop.spec.ts can order.
    env: { TRANSIT_LIFE_DEV_PAGES: '1', SHOP_ENABLED: '1' },
    url,
    reuseExistingServer: !process.env['CI'],
    timeout: 60_000,
  },
});

export default config;
