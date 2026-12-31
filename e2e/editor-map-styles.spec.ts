// Our own map styles (src/map/designed-styles.ts) in the built app: the Style step offers them
// as "Poster maps", and picking one makes MapLibre load OpenFreeMap's vector tiles for our style
// JSON, not one of OpenFreeMap's style URLs. The fixtures abort every request off the app, so
// the test sees what the map asks for without loading it.
/* oxlint-disable no-await-in-loop -- browser steps run one after another, on purpose */
import { addLines, step } from './editor-steps';
import { expect, test } from './fixtures';

test('the Style step offers our poster maps, and they load tiles for our own style', async ({
  page,
}) => {
  await page.goto('/editor?new=1&background=plain');
  await addLines(page, ['U1']);
  await step(page, 4).click();

  const maps = page.getByRole('group', { name: 'Map background' });
  for (const name of [
    'Poster colors',
    'Land and water',
    'Line art',
    'Old atlas',
    'Blue lines',
    'Noir',
  ])
    await expect(maps.getByRole('radio', { name, exact: true })).toBeVisible();

  const requested: string[] = [];
  page.on('request', (request) => requested.push(request.url()));
  await maps.getByRole('radio', { name: 'Poster colors', exact: true }).check();
  await expect
    .poll(() => requested.some((url) => url.startsWith('https://tiles.openfreemap.org/planet')))
    .toBe(true);
  expect(requested.filter((url) => url.includes('/styles/'))).toEqual([]);

  // The map credit is on the poster, and the palette's map stays when the palette changes.
  await expect(page.getByText(/OpenStreetMap contributors/).first()).toBeVisible();
  await page.getByRole('radio', { name: 'Midnight' }).click();
  await expect(maps.getByRole('radio', { name: 'Poster colors', exact: true })).toBeChecked();
});
