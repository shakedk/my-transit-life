import { fileURLToPath } from 'node:url';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

// Two kinds of unit tests:
//   node    — *.test.ts, fast, run in Node: schemas, providers, stores, pure helpers
//   browser — *.browser.test.ts(x), run in real headless Chromium: React components, canvas,
//             IndexedDB, deck.gl. Use vitest-browser-react's render() there.
// Tests never touch the network or need keys: they use the bundled sample data and the plain
// (no tiles) background.

const src = fileURLToPath(new URL('./src', import.meta.url));

const config: ViteUserConfig = defineConfig({
  resolve: { alias: { '@': src } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: ['src/**/*.test.ts'],
          exclude: ['**/*.browser.test.ts', '**/node_modules/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['src/**/*.browser.test.{ts,tsx}'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({
              // SwiftShader = software WebGL, so deck.gl renders on CI machines without a GPU.
              launchOptions: { args: ['--enable-unsafe-swiftshader'] },
            }),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});

export default config;
