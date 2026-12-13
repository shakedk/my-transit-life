// The same poster open in two tabs: the second never silently overwrites the first's work.
import { expect, test } from './fixtures';

test('a poster changed in another tab is not overwritten, and can be reopened', async ({
  page,
  context,
}) => {
  await page.goto('/editor?new=1&background=plain');
  await page
    .getByTestId('sample-networks')
    .getByRole('button', { name: /Berliner Verkehrsbetriebe/ })
    .click();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  const id = await page.evaluate(() => sessionStorage.getItem('transit-life.current-poster'));
  expect(id).toBeTruthy();

  // A second tab opens the same poster (as from My posters).
  const other = await context.newPage();
  await other.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    return url.host === new URL(page.url()).host ? route.continue() : route.abort();
  });
  await other.goto(`/editor?id=${id}`);
  await expect(other.getByRole('heading', { name: 'Pick routes' })).toBeVisible();

  // Tab 1 renames the poster; tab 2 hears of it and does not save over it.
  await page.getByRole('button', { name: /rename/ }).click();
  await page.getByRole('textbox', { name: 'Poster name' }).fill('From tab one');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  const notice = other.getByTestId('save-problem');
  await expect(notice).toContainText('changed in another tab');
  await expect(other.getByTestId('save-status')).toHaveAttribute('data-status', 'conflict');

  // Tab 2 opens the newer version.
  await notice.getByRole('button', { name: 'Open the newer version' }).click();
  await expect(notice).toBeHidden();
  await expect(other.getByRole('banner')).toContainText('From tab one');
  await other.close();
});
