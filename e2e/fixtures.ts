// Shared Playwright fixtures. Every e2e spec imports `test` and `expect` from here, not from
// @playwright/test, so that:
//   - requests to any host but the app are aborted: tests never touch the network (no tiles,
//     no Transitland), and pass offline and in CI with no keys;
//   - an uncaught error in the page fails the test.

import { test as base, expect } from '@playwright/test';

export const test = base.extend<{ pageErrors: Error[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: Error[] = [];
      page.on('pageerror', (error) => errors.push(error));
      await use(errors);
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
  page: async ({ page, baseURL }, use) => {
    const appHost = new URL(baseURL ?? 'http://localhost').host;
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const local = url.host === appHost || url.protocol === 'data:' || url.protocol === 'blob:';
      return local ? route.continue() : route.abort('blockedbyclient');
    });
    await use(page);
  },
});

export { expect };
