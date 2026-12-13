// The Content Security Policy, end to end: every page gets a policy with a fresh nonce and no
// 'unsafe-inline' for scripts, Next's inline scripts carry that nonce, and nothing on the home
// page, the editor or a drawn poster (transit-braid's worker and WebAssembly) trips the policy.
// A violation shows up as a `securitypolicyviolation` event and a console error; both fail.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Records CSP violations (from before the first script runs) as "<directive> <blocked URI>",
 * and CSP console errors.
 */
async function watchCsp(
  page: Page,
): Promise<{ console: string[]; events: () => Promise<string[]> }> {
  const console: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (/content security policy|refused to (execute|load|apply|evaluate)/iu.test(text)) {
      console.push(text);
    }
  });
  await page.addInitScript(() => {
    const seen: string[] = [];
    Reflect.set(window, 'cspViolations', seen);
    document.addEventListener('securitypolicyviolation', (event) => {
      seen.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  return {
    console,
    events: () =>
      page.evaluate(() => {
        const seen: unknown = Reflect.get(window, 'cspViolations');
        return Array.isArray(seen) ? seen.map(String) : [];
      }),
  };
}

function scriptSources(csp: string): string[] {
  const directive = csp.split(';').find((part) => part.trim().startsWith('script-src '));
  return directive?.trim().split(/\s+/u).slice(1) ?? [];
}

for (const path of ['/', '/editor']) {
  test(`${path} runs with a nonce-only script policy and no CSP violations`, async ({ page }) => {
    const csp = await watchCsp(page);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const policy = response?.headers()['content-security-policy'] ?? '';
    const sources = scriptSources(policy);
    expect(sources).not.toContain("'unsafe-inline'");
    expect(sources).not.toContain("'unsafe-eval'");
    expect(sources).toContain("'wasm-unsafe-eval'");
    const nonce = sources.find((s) => s.startsWith("'nonce-"))?.slice(7, -1);
    expect(nonce).toBeTruthy();

    // Every script tag Next wrote carries this response's nonce.
    const html = await response!.text();
    const tags = html.match(/<script\b[^>]*>/gu) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toContain(`nonce="${nonce}"`);

    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await csp.events()).toEqual([]);
    expect(csp.console).toEqual([]);
  });
}

test('a new nonce on every request', async ({ request }) => {
  const policies = await Promise.all(
    [1, 2, 3].map(async () => (await request.get('/editor')).headers()['content-security-policy']),
  );
  expect(new Set(policies).size).toBe(3);
});

test('a poster draws (braid worker + WebAssembly) with no CSP violations', async ({ page }) => {
  const csp = await watchCsp(page);
  await page.goto('/dev/poster?layout=swiss&interactive=0');
  const map = page.getByTestId('poster-map');
  await expect(map).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
  expect(Number(await map.getAttribute('data-routes-drawn'))).toBeGreaterThan(0);
  expect(await map.getAttribute('data-braid-problem')).toBeNull();
  expect(await csp.events()).toEqual([]);
  expect(csp.console).toEqual([]);
});

test('an injected inline script without the nonce is blocked', async ({ page }) => {
  const csp = await watchCsp(page);
  await page.goto('/editor');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = "document.body.dataset.injected = 'ran';";
    document.body.append(script);
  });
  await expect.poll(async () => (await csp.events()).length).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.body.dataset['injected'] ?? 'blocked')).toBe('blocked');
  expect((await csp.events())[0]).toMatch(/^script-src/u);
});

test('static build files get a policy with no inline scripts at all', async ({ page, request }) => {
  const response = await page.goto('/');
  const html = (await response?.text()) ?? '';
  const chunk = /\/_next\/static\/[^"]+\.js/u.exec(html)?.[0];
  expect(chunk).toBeTruthy();
  const file = await request.get(chunk!);
  const sources = scriptSources(file.headers()['content-security-policy'] ?? '');
  expect(sources).toEqual(["'self'", "'wasm-unsafe-eval'"]);
});
