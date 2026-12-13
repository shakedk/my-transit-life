// What the map tells the editor, shown to the user: the other paper orientation when it prints
// the routes notably larger (one click, one undo step), and Mapbox styles only for a token Mapbox
// accepts (a revoked one offers the keyless styles and says why).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const step = (page: Page, n: number) =>
  page.getByRole('button', { name: new RegExp(`^Step ${n}:`) });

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

test('Mapbox styles are offered only for a token Mapbox accepts', async ({ page }) => {
  // Mapbox answers as it does for the old, revoked token. (Registered after the fixture's
  // catch-all, so it wins for this host.)
  let checks = 0;
  await page.route('https://api.mapbox.com/**', (route) => {
    checks += 1;
    return route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"message":"Not Authorized - Invalid Token"}',
    });
  });
  await sampleWithRoute(page, /Metro U2$/);
  await step(page, 4).click();
  const background = page.getByRole('group', { name: 'Map background' });
  await expect(background.getByRole('radio').first()).toBeVisible();
  // A configured token is checked as soon as the picker shows; without one nothing is asked.
  await page.waitForLoadState('networkidle');
  await expect(background.getByRole('radio', { name: /Mapbox/ })).toHaveCount(0);
  const note = page.getByTestId('mapbox-note');
  if (checks > 0) {
    await expect(note).toContainText('Mapbox refused the token (401)');
    expect(checks).toBe(1);
  } else {
    await expect(note).toHaveCount(0);
  }
});
