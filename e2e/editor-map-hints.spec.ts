// What the map tells the editor, shown to the user: the other paper orientation when it prints
// the routes notably larger (one click, one undo step).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** True when the poster preview is wider than tall. */
async function landscape(page: Page): Promise<boolean> {
  const b = await page.getByTestId('poster-view').boundingBox();
  return b !== null && b.width > b.height;
}

/** A new poster of the BVG sample with one route, on the plain background. */
async function sampleWithRoute(page: Page, name: RegExp) {
  await page.goto('/editor?new=1&background=plain');
  await page
    .getByTestId('sample-networks')
    .getByRole('button', { name: /Berliner Verkehrsbetriebe/ })
    .click();
  const routes = page.getByRole('list', { name: 'Routes of Berliner Verkehrsbetriebe' });
  const checkbox = routes.getByRole('checkbox', { name });
  await checkbox.click();
  await expect(checkbox).toBeChecked({ timeout: 15_000 });
}

test('a wide line on portrait paper offers landscape, in one undo step', async ({ page }) => {
  // U1 runs east to west: landscape prints it about 1.5× larger.
  await sampleWithRoute(page, /Metro U1$/);
  const advice = page.getByTestId('orientation-advice');
  await expect(advice).toContainText('Landscape prints these routes');
  expect(await landscape(page)).toBe(false);

  await advice.getByRole('button', { name: 'Switch to landscape' }).click();
  await expect.poll(() => landscape(page)).toBe(true);
  await expect(advice).toBeHidden();

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => landscape(page)).toBe(false);
  // The hint comes back, and can be put away.
  await expect(advice).toBeVisible();
  await advice.getByRole('button', { name: 'Dismiss the orientation hint' }).click();
  await expect(advice).toBeHidden();
});
