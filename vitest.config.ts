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
        // Pre-bundle what browser tests import. Otherwise a dependency first imported by a new
        // test file (after a merge, say) is found only mid-run: Vite re-bundles, reloads the page
        // and that file fails ("Vite unexpectedly reloaded a test"). Add new browser deps here.
        optimizeDeps: {
          include: [
            '@deck.gl/core',
            '@deck.gl/layers',
            '@deck.gl/react',
            'bidi-js',
            'idb-keyval',
            'mapbox-gl',
            'maplibre-gl',
            'next/dynamic',
            'next/link',
            'react',
            'react-dom/client',
            'react/jsx-dev-runtime',
            'transit-braid',
            'transit-braid-deck',
            'vitest-browser-react',
            'zod',
            'zustand',
          ],
        },
        test: {
          name: 'browser',
          include: ['src/**/*.browser.test.{ts,tsx}'],
          // One file at a time: they share the page's origin, so IndexedDB (which several test
          // files clear and fill) would otherwise change under a test running beside them.
          fileParallelism: false,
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
