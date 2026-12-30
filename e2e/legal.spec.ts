// The Terms, Privacy and Credits pages: linked from the home page, marked as drafts while a
// lawyer has not checked them, and kept out of search engines until then.
import { expect, test } from './fixtures';

test('the home page links the legal pages, and the drafts say so', async ({ page }) => {
  await page.goto('/');
  const legal = page.getByRole('navigation', { name: 'Legal' });
  await legal.getByRole('link', { name: 'Terms of Use' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Transit Life Terms of Use' }),
  ).toBeVisible();
  await expect(page.getByRole('note')).toContainText('Draft');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');

  await page
    .getByRole('navigation', { name: 'Legal' })
    .getByRole('link', { name: 'Privacy Policy' })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Transit Life Privacy Policy' }),
  ).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Legal' })
    .getByRole('link', { name: 'Credits' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Credits' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'OpenStreetMap' })).toHaveAttribute(
    'href',
    'https://www.openstreetmap.org/copyright',
  );
  await expect(page.getByRole('note')).toHaveCount(0);
});
