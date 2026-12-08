// The smoke test: the app starts, the home page links to the editor, the editor shows a poster,
// and every page carries the security headers. It relies only on: a level-1 heading on each
// page, a link to /editor on the home page, and `data-testid="poster-view"` on PosterView.
import { expect, test } from './fixtures';

test('home page links to the editor, which shows a poster', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Transit Life');
  await page.locator('a[href="/editor"]').first().click();
  await expect(page).toHaveURL(/\/editor$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('poster-view')).toBeVisible();
});

for (const path of ['/', '/editor']) {
  test(`${path} sends the security headers`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const headers = response?.headers() ?? {};
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy']).toContain("'wasm-unsafe-eval'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['x-powered-by']).toBeUndefined();
  });
}
