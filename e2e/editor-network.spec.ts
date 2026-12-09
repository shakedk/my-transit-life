// Picking and switching networks in the editor (bundled samples, plain background): the map
// moves to the network's city, the poster's text follows the network unless the user wrote
// their own, and the route list shows each route in the color it has on the poster.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const step = (page: Page, n: number) =>
  page.getByRole('button', { name: new RegExp(`^Step ${n}:`) });

async function pick(page: Page, name: RegExp) {
  await step(page, 1).click();
  await page.getByTestId('sample-networks').getByRole('button', { name }).click();
  const confirm = page.getByRole('button', { name: 'Switch network' });
  // Switching away from a network with routes on the poster asks first.
  await Promise.race([
    confirm.waitFor({ timeout: 3000 }).then(() => confirm.click()),
    page.getByRole('heading', { name: 'Pick routes' }).waitFor({ timeout: 3000 }),
  ]).catch(() => undefined);
  await expect(page.getByRole('heading', { name: 'Pick routes' })).toBeVisible();
}

test('a picked network frames its city, and the text follows the network', async ({ page }) => {
  await page.goto('/editor?new=1&background=plain');
  const poster = page.getByTestId('poster-view');

  await pick(page, /London Underground/);
  // The facts line shows the map's center: London, before any route is on the poster.
  await expect(poster).toContainText(/51\.\d{4}°\sN/, { timeout: 15_000 });
  await expect(page.getByRole('banner')).toContainText('London Underground (TfL)');
  const routes = page.getByRole('list', { name: /^Routes of London/ });
  const bakerloo = routes.getByRole('checkbox').first();
  await bakerloo.click();
  await expect(bakerloo).toBeChecked({ timeout: 15_000 });

  // Switching networks: the text the old network gave follows the new one.
  await pick(page, /Berliner Verkehrsbetriebe/);
  await expect(poster).toContainText(/52\.\d{4}°\sN/, { timeout: 15_000 });
  await step(page, 4).click();
  const title = page.getByRole('textbox', { name: 'Title', exact: true });
  const subtitle = page.getByRole('textbox', { name: 'Subtitle' });
  await expect(title).toHaveValue('Berlin');
  await expect(subtitle).toHaveValue('Berliner Verkehrsbetriebe');
  await expect(page.getByRole('banner')).toContainText('Berliner Verkehrsbetriebe');

  // Text the user wrote stays.
  await title.fill('Our trip');
  await pick(page, /London Underground/);
  await step(page, 4).click();
  await expect(title).toHaveValue('Our trip');
  await expect(subtitle).toHaveValue('London Underground (TfL)');
});

test('the route list shows the color a route has on the poster', async ({ page }) => {
  await page.goto('/editor?new=1&background=plain');
  await pick(page, /Berliner Verkehrsbetriebe/);
  const list = page.getByRole('list', { name: 'Routes of Berliner Verkehrsbetriebe' });
  // Trams have no color in the feed: no made-up badge color before one is picked.
  const m1 = list.getByRole('listitem').filter({ hasText: /Tram M1$/ });
  const badge = m1.getByText('M1', { exact: true });
  await expect(badge).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await m1.getByRole('checkbox').click();
  await expect(m1.getByRole('checkbox')).toBeChecked({ timeout: 15_000 });
  const onPoster = page
    .getByRole('list', { name: 'Routes on this poster' })
    .getByText('M1', { exact: true })
    .first(); // the badge (then the row's title)
  const color = await onPoster.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(color).not.toBe('rgb(255, 255, 255)');
  await expect(badge).toHaveCSS('background-color', color);
});
