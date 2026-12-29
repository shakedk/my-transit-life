// Shared steps for the editor specs. With no keys (as e2e runs), place search answers the bundled
// sample city (Berlin) and the area lists the bundled BVG sample, so these steps need no stubs.
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/** The step rail's button for step `n` (1: Place, 2: Lines, 3: Stops, 4: Style, 5: Stickers). */
export const step = (page: Page, n: number) =>
  page.getByRole('button', { name: new RegExp(`^Step ${n}:`) });

/** The lines in the Lines step's "On the poster" tray. */
export const onThePoster = (page: Page) =>
  page.getByRole('list', { name: 'On the poster', exact: true }).getByRole('listitem');

/** Finds a place in the Place step and picks it (with no key: the sample Berlin). */
export async function pickPlace(page: Page, text = 'Berlin', name: RegExp = /Berlin/) {
  await step(page, 1).click();
  await page.getByRole('combobox', { name: 'Find a place' }).fill(text);
  await page.getByRole('option', { name }).click();
}

/**
 * Adds lines of one mode in the Lines step and waits until each is on the poster. With no place
 * picked, the Lines step searches the map as it is: a new poster shows Berlin, so the BVG sample.
 */
export async function addLines(page: Page, names: readonly string[], mode = 'Metro') {
  await step(page, 2).click();
  await expect(page.getByRole('heading', { name: 'Pick your lines' })).toBeVisible();
  const tab = page.getByRole('tab', { name: mode, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const find = page.getByRole('searchbox', { name: `Find a ${mode.toLowerCase()} line` });
  for (const name of names) {
    const button = page.getByRole('button', { name: `Add ${name}`, exact: true });
    // Only the first lines show: find it by its number, as a person would.
    // oxlint-disable-next-line no-await-in-loop -- one line at a time, as a person adds them
    await find.fill(name);
    // oxlint-disable-next-line no-await-in-loop -- see above
    await button.click();
    // oxlint-disable-next-line no-await-in-loop -- see above
    await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  }
  await find.fill('');
}
