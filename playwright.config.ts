import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

// End-to-end tests: start the production build (`pnpm build` first; `pnpm check` does) and
// check it in a real Chromium. They use the bundled sample data and the plain background, so
// they need no network and no keys.
const port = 3100;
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
    command: 'pnpm start',
    url,
    reuseExistingServer: !process.env['CI'],
    timeout: 60_000,
  },
});

export default config;
