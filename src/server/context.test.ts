// The shared context picks its rate limits by how the server runs: no per-client limits on the
// development server (`pnpm dev`), and always in a production build. In a build `next build`
// replaces `process.env.NODE_ENV` with "production"; here the variable is set at run time.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** context.ts loaded afresh (its shared context is built on first use) under `nodeEnv`. */
async function loadContext(nodeEnv: string) {
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.stubEnv('TRANSITLAND_API_KEY', 'context-test-key-0000');
  vi.resetModules();
  return import('./context');
}

describe('the development server', () => {
  it('is NODE_ENV=development and nothing else', async () => {
    const { isDevServer } = await loadContext('test');
    for (const [nodeEnv, dev] of [
      ['development', true],
      ['production', false],
      ['test', false],
      ['', false],
      ['Development', false],
    ] as const) {
      vi.stubEnv('NODE_ENV', nodeEnv);
      expect(isDevServer()).toBe(dev);
    }
  });

  it('runs without per-client limits, and says so once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { apiContext, DEV_LIMITS_NOTICE } = await loadContext('development');
    const context = apiContext();
    expect(context.limiter).toBeNull();
    expect(context.service).not.toBeNull();
    expect(apiContext()).toBe(context);
    expect(warn.mock.calls).toEqual([[`[api] ${DEV_LIMITS_NOTICE}`]]);
  });

  it('is never the production server: it limits every client', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { apiContext, DEV_LIMITS_NOTICE } = await loadContext('production');
    expect(apiContext().limiter).not.toBeNull();
    expect(warn.mock.calls.flat()).not.toContain(`[api] ${DEV_LIMITS_NOTICE}`);
  });
});

describe('place search', () => {
  it('is on only with GEOAPIFY_API_KEY', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('GEOAPIFY_API_KEY', '');
    expect((await loadContext('production')).apiContext().places).toBeNull();
    vi.stubEnv('GEOAPIFY_API_KEY', 'context-test-geoapify-0000');
    const { apiContext } = await loadContext('production');
    expect(apiContext().places).not.toBeNull();
  });
});
