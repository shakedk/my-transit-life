// The shop end to end with its fake providers (the e2e server sets SHOP_ENABLED=1): order a
// print from the editor, the browser makes and uploads the print file, the fake payment page
// sends the buyer back, and the order page confirms it and shows it at the printer.
import { addLines } from './editor-steps';
import { expect, test } from './fixtures';

test('a buyer orders a print and lands on the order page', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/editor?new=1&background=plain');
  await addLines(page, ['U1']);
  await page.getByRole('button', { name: 'Order a print' }).click();
  const dialog = page.getByRole('dialog', { name: 'Order a print' });
  await expect(dialog.getByText('Nothing is charged and nothing is printed.')).toBeVisible();
  await expect(dialog.getByTestId('order-product')).toContainText('$29.00');
  await dialog.getByRole('button', { name: 'Order for $29.00' }).click();

  await page.waitForURL(/\/order\/[A-Za-z0-9_-]{22}\?ref=/u, { timeout: 60_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'At the printer' })).toBeVisible();
  await expect(page.getByText('A4 matte poster')).toBeVisible();
  // The order page is private: not indexed, and it sends no referrer.
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');

  // A reload confirms nothing twice: the order stays at the printer.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'At the printer' })).toBeVisible();
});

test('an unknown order says so', async ({ page }) => {
  await page.goto('/order/AAAAAAAAAAAAAAAAAAAAAA');
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('There is no such order.');
});
