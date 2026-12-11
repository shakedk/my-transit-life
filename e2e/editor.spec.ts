// The editor end to end, on the plain background and with no network access (the fixture blocks
// every other host). Two ways in:
//   - the main flow on a bundled sample network (public/samples, through the data layer);
//   - the same edits on a poster imported from a file built here.
// Each test checks that the work survives a reload (IndexedDB autosave).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const stop = (id: string, name: string, lon: number, lat: number, routeIds: string[]) => ({
  id,
  name,
  position: [lon, lat],
  routeIds,
  dot: null,
  label: { text: name, visible: true, offset: [0, 0], anchor: 'start' },
});

/** A tiny poster file: two crossing routes, sharing one station. `edit` changes the poster. */
function posterFile(edit?: (poster: { stops: ReturnType<typeof stop>[] }) => void): string {
  const now = '2026-12-08T12:00:00.000Z';
  const poster = {
    schemaVersion: 1,
    id: 'e2e-poster',
    name: 'E2E poster',
    createdAt: now,
    updatedAt: now,
    network: {
      source: 'sample',
      // Not one of the bundled samples: the routes list says so, and nothing goes to the live API.
      id: 'o-u33d-testtransit~sample',
      name: 'Test Transit',
      attribution: null,
    },
    routes: [
      {
        id: 'r1',
        onestopId: null,
        shortName: 'A',
        name: 'West – East',
        mode: 'subway',
        color: '#e4002b',
        geometry: {
          type: 'MultiLineString',
          coordinates: [
            [
              [13.3, 52.5],
              [13.4, 52.5],
              [13.5, 52.5],
            ],
          ],
        },
      },
      {
        id: 'r2',
        onestopId: null,
        shortName: 'B',
        name: 'North – South',
        mode: 'tram',
        color: '#0072ce',
        geometry: {
          type: 'MultiLineString',
          coordinates: [
            [
              [13.4, 52.6],
              [13.4, 52.5],
              [13.4, 52.4],
            ],
          ],
        },
      },
    ],
    stops: [
      stop('s1', 'West End', 13.3, 52.5, ['r1']),
      stop('s2', 'Central', 13.4, 52.5, ['r1', 'r2']),
      stop('s3', 'East Gate', 13.5, 52.5, ['r1']),
      stop('s4', 'North Park', 13.4, 52.6, ['r2']),
      stop('s5', 'South Yard', 13.4, 52.4, ['r2']),
    ],
    basemap: { kind: 'plain', color: '#e9e5dc' },
    layout: { id: 'classic', paper: 'A3', orientation: 'portrait' },
    palette: {
      paper: '#f4f1ea',
      ink: '#1d1d1b',
      accent: '#1d1d1b',
      stopFill: '#ffffff',
      stopStroke: '#1d1d1b',
    },
    fonts: { title: 'bebas-neue', body: 'inter' },
    text: { title: 'Test lines', subtitle: '' },
    style: {
      lineWidth: 8,
      lineGap: 2,
      dot: { shape: 'circle', size: 14, fill: null, stroke: null },
      labelSize: 18,
    },
    stickers: [],
    view: { center: [13.4, 52.5], zoom: 10, bearing: 0 },
  };
  edit?.(poster);
  return JSON.stringify({ format: 'transit-life-poster', poster, assets: [] });
}

/** A 2×2 PNG (red, green, blue, white). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAAMIM/4EAAB/uBfsL2WiLAAAAAElFTkSuQmCC',
  'base64',
);

const step = (page: Page, n: number) =>
  page.getByRole('button', { name: new RegExp(`^Step ${n}:`) });

/**
 * New posters start on the OpenFreeMap street map, whose tiles tests never load: start this one
 * on the plain background instead.
 */
async function newPlainPoster(page: Page) {
  await page.goto('/editor?new=1&background=plain');
  await expect(page.getByRole('heading', { name: 'Choose a network' })).toBeVisible();
}

async function waitSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
}

/** Style and sticker edits shared by both flows, then a reload and the checks. */
async function styleAndCheck(page: Page, routeCount: number) {
  await step(page, 4).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('My lines');
  await page.getByRole('radio', { name: 'Framed' }).check();
  await page.getByRole('radio', { name: 'Midnight' }).check();
  await page.getByRole('button', { name: 'Pastel' }).click();

  await step(page, 5).click();
  await page.getByRole('button', { name: 'Add Heart sticker' }).click();
  await expect(page.getByTestId('inspector')).toContainText('Sticker');
  await waitSaved(page);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await step(page, 5).click();
  await expect(
    page.getByRole('list', { name: 'Stickers on this poster' }).getByRole('listitem'),
  ).toHaveCount(1);
  await step(page, 4).click();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('My lines');
  await expect(page.getByRole('radio', { name: 'Framed' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Midnight' })).toBeChecked();
  await step(page, 2).click();
  await expect(
    page.getByRole('list', { name: 'Routes on this poster' }).getByRole('listitem'),
  ).toHaveCount(routeCount);
}

test('main flow on a sample network persists across a reload', async ({ page }) => {
  await newPlainPoster(page);
  await page
    .getByTestId('sample-networks')
    .getByRole('button', { name: /Berliner Verkehrsbetriebe/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Pick routes' })).toBeVisible();
  await expect(page.getByText('Sample data').first()).toBeVisible();
  // The poster carries the sample's license credit.
  await expect(page.getByTestId('inspector')).toContainText('DELFI');

  // Ticking a route loads its shape and stops; the box is checked once it is on the poster.
  const routes = page.getByRole('list', { name: 'Routes of Berliner Verkehrsbetriebe' });
  const u1 = routes.getByRole('checkbox', { name: /Metro U1$/ });
  const u2 = routes.getByRole('checkbox', { name: /Metro U2$/ });
  await u1.click();
  await expect(u1).toBeChecked({ timeout: 15_000 });
  await u2.click();
  await expect(u2).toBeChecked({ timeout: 15_000 });
  const onPoster = page.getByRole('list', { name: 'Routes on this poster' }).getByRole('listitem');
  await expect(onPoster).toHaveCount(2);
  await expect(onPoster.first()).toContainText(/\d+ stops/);

  await step(page, 3).click();
  await expect(page.getByText(/of \d+ stops shown/)).toBeVisible();
  await page
    .getByRole('group', { name: 'Show stops of every route' })
    .getByRole('button', { name: 'Ends' })
    .click();
  const firstStop = page.getByTestId('stop-row').first().getByRole('checkbox');
  await firstStop.setChecked(!(await firstStop.isChecked()));

  await styleAndCheck(page, 2);
});

test('editing an imported poster persists across a reload', async ({ page }) => {
  await page.goto('/editor?new=1&background=plain');
  await page.getByTestId('import-file-input').setInputFiles({
    name: 'e2e.transit-life.json',
    mimeType: 'application/json',
    buffer: Buffer.from(posterFile()),
  });
  await expect(page.getByRole('heading', { name: 'Pick routes' })).toBeVisible();
  await expect(page.getByText('Sample data').first()).toBeVisible();
  const onPoster = page.getByRole('list', { name: 'Routes on this poster' }).getByRole('listitem');
  await expect(onPoster).toHaveCount(2);

  // Stops: interchanges only, then show one more by hand.
  await step(page, 3).click();
  await page
    .getByRole('group', { name: 'Show stops of every route' })
    .getByRole('button', { name: 'Interchanges' })
    .click();
  await expect(page.getByText(/1\s+of 5 stops shown/)).toBeVisible();
  await page.getByRole('checkbox', { name: 'Show stop West End' }).check();
  await expect(page.getByText(/2\s+of 5 stops shown/)).toBeVisible();

  // Rename a label in place.
  await page.getByRole('button', { name: 'Rename label of Central' }).click();
  const rename = page.getByRole('textbox', { name: 'Label for Central' });
  await rename.fill('Central Station');
  await rename.press('Enter');
  await expect(page.getByRole('button', { name: /Central Station/ }).first()).toBeVisible();

  await styleAndCheck(page, 2);
  await step(page, 3).click();
  await expect(page.getByText(/2\s+of 5 stops shown/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Central Station/ }).first()).toBeVisible();
});

test('undo, redo, delete and arrow keys work from the keyboard', async ({ page }) => {
  await newPlainPoster(page);
  await step(page, 5).click();
  await page.getByRole('button', { name: 'Add Star sticker' }).click();
  const across = page.getByRole('slider', { name: 'Across' });
  const before = Number(await across.inputValue());

  // Arrow keys nudge the selected sticker (focus on the page, not a field).
  await page.getByRole('heading', { name: 'Add stickers' }).click();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(across).not.toHaveValue(String(before));

  const stickers = page
    .getByRole('list', { name: 'Stickers on this poster' })
    .getByRole('listitem');
  await expect(stickers).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(page.getByText('No stickers yet.')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(stickers).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.getByText('No stickers yet.')).toBeVisible();
});

test('a bad poster file is refused with a friendly message', async ({ page }) => {
  await page.goto('/editor?new=1&background=plain');
  const input = page.getByTestId('import-file-input');
  await input.setInputFiles({
    name: 'x.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{oops'),
  });
  await expect(page.getByRole('alert').filter({ hasText: 'not valid JSON' })).toBeVisible();
  await input.setInputFiles({
    name: 'x.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ format: 'transit-life-poster', poster: { schemaVersion: 1 }, assets: [] }),
    ),
  });
  await expect(page.getByRole('alert').filter({ hasText: 'Not a valid poster' })).toBeVisible();
  // The editor still has its own (empty) poster.
  await expect(page.getByRole('heading', { name: 'Choose a network' })).toBeVisible();
});

test('sticker uploads accept real images and refuse fakes', async ({ page }) => {
  await newPlainPoster(page);
  await step(page, 5).click();
  const input = page.getByTestId('sticker-upload-input');
  // An SVG wearing a .png name and type: refused by its bytes.
  await input.setInputFiles({
    name: 'evil.png',
    mimeType: 'image/png',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  });
  await expect(page.getByRole('alert').filter({ hasText: 'PNG, JPEG or WebP' })).toBeVisible();
  await input.setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG });
  const stickers = page
    .getByRole('list', { name: 'Stickers on this poster' })
    .getByRole('listitem');
  await expect(stickers).toHaveCount(1);
  await expect(stickers.first()).toContainText('Your image');
  await waitSaved(page);
  await page.reload();
  await step(page, 5).click();
  await expect(stickers).toHaveCount(1);
  // Its thumbnail comes back from IndexedDB as a blob: URL.
  await expect(stickers.first().locator('img')).toHaveAttribute('src', /^blob:/);
});

test('the home page lists saved posters: open, duplicate, delete', async ({ page }) => {
  await page.goto('/editor?new=1&background=plain');
  await page.getByTestId('import-file-input').setInputFiles({
    name: 'e2e.json',
    mimeType: 'application/json',
    buffer: Buffer.from(posterFile()),
  });
  await expect(page.getByRole('heading', { name: 'Pick routes' })).toBeVisible();
  await page.goto('/');
  const cards = page.getByRole('list', { name: 'Saved posters' }).getByRole('listitem');
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: 'Duplicate E2E poster' }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Copy of E2E poster' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete Copy of E2E poster' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cards).toHaveCount(1);
  await page.getByRole('link', { name: 'E2E poster' }).click();
  await expect(page).toHaveURL(/\/editor$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E poster');
});

test('a stop label dragged on the poster keeps its place after a reload', async ({ page }) => {
  // Central's label is placed by hand, 30 units right of and 40 above the stop.
  const file = posterFile((poster) => {
    const central = poster.stops.find((s) => s.id === 's2');
    if (central) central.label.offset = [30, -40];
  });
  await page.goto('/editor?new=1&background=plain');
  await page.getByTestId('import-file-input').setInputFiles({
    name: 'drag.transit-life.json',
    mimeType: 'application/json',
    buffer: Buffer.from(file),
  });
  await expect(page.getByRole('heading', { name: 'Pick routes' })).toBeVisible();
  await expect(page.getByTestId('poster-map')).toHaveAttribute('data-status', 'ready');
  await expect(page.getByTestId('poster-view')).toHaveAttribute('data-fonts-ready', 'true');

  // Central is at the view's center, the middle of the map box; one poster unit is 1/1000 of
  // the poster's width. Grab the label a little way into its text and drag it.
  const map = await page.getByTestId('poster-map').boundingBox();
  const poster = await page.getByTestId('poster-view').boundingBox();
  if (!map || !poster) throw new Error('no poster on the page');
  const u = poster.width / 1000;
  const start = {
    x: map.x + map.width / 2 + 30 * u + 18 * u * 1.2,
    y: map.y + map.height / 2 - 40 * u,
  };
  const move = { x: 64, y: 48 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + move.x, start.y + move.y, { steps: 8 });
  await page.mouse.up();

  // The drag selected the label and stored its new offset (one undo step).
  const inspector = page.getByTestId('inspector');
  await expect(inspector).toContainText('Central');
  const offsetX = inspector.getByRole('slider', { name: 'Offset X' });
  const offsetY = inspector.getByRole('slider', { name: 'Offset Y' });
  const expected = { x: 30 + move.x / u, y: -40 + move.y / u };
  const near = async (slider: typeof offsetX, value: number) =>
    expect.poll(async () => Math.abs(Number(await slider.inputValue()) - value)).toBeLessThan(4);
  await near(offsetX, expected.x);
  await near(offsetY, expected.y);
  await waitSaved(page);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await step(page, 3).click();
  await page
    .getByRole('button', { name: /^Central/ })
    .first()
    .click();
  await expect(inspector).toContainText('By hand');
  await near(offsetX, expected.x);
  await near(offsetY, expected.y);
});
