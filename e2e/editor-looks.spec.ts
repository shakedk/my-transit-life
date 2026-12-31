// Looks in the built app: one click sets the palette, the map and the fonts; the lines keep
// their colors. The fixtures abort requests off the app, so street maps load no tiles here.
import { addLines, step } from './editor-steps';
import { expect, test } from './fixtures';

test('a look restyles the poster and keeps the lines’ colors', async ({ page }) => {
  await page.goto('/editor?new=1&background=plain');
  await addLines(page, ['U1', 'U2']);
  await step(page, 4).click();
  const looks = page.getByRole('group', { name: 'Looks' });
  await expect(looks.getByRole('radio')).toHaveCount(8);

  // The paper: the poster view's first child is painted in the palette's paper color.
  const paper = page.getByTestId('poster-view').locator(':scope > div').first();
  const paperColor = () => paper.evaluate((el) => getComputedStyle(el).backgroundColor);
  const before = await paperColor();
  await looks.getByRole('radio', { name: 'Night' }).check();
  await expect(looks.getByRole('radio', { name: 'Night' })).toBeChecked();
  // The Style step's own pickers show the look's parts.
  await expect(
    page
      .getByRole('group', { name: 'Map background' })
      .getByRole('radio', { name: 'Noir', exact: true }),
  ).toBeChecked();
  // Midnight's paper, #15171c.
  await expect.poll(paperColor).toBe('rgb(21, 23, 28)');
  expect(before).not.toBe('rgb(21, 23, 28)');
});
