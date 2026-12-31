// Phones (owner's answer 16): Transit Life is made for tablets and computers. Below 640 px the
// home page still lists the saved posters, a poster opens to look at with a friendly note, and
// Export still works; "Edit anyway" brings the editor back. Plain background, no network.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const PHONE = { width: 390, height: 844 };

const stop = (id: string, name: string, lon: number) => ({
  id,
  name,
  position: [lon, 52.5],
  routeIds: ['r1'],
  dot: null,
  label: { text: name, visible: true, offset: [0, 0], anchor: 'start' },
  visible: true,
});

/** A small poster file (schema version 2): one route, two stops, plain background. */
function posterFile(): string {
  const now = '2026-12-09T09:00:00.000Z';
  const poster = {
    schemaVersion: 2,
    id: 'phone-poster',
    name: 'Pocket poster',
    createdAt: now,
    updatedAt: now,
    network: { source: 'sample', id: 'o-u33d-testtransit~sample', name: 'Test', attribution: null },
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
              [13.5, 52.5],
            ],
          ],
        },
      },
    ],
    stops: [stop('s1', 'West End', 13.3), stop('s2', 'East Gate', 13.5)],
    basemap: { kind: 'plain', color: '#e9e5dc' },
    layout: { id: 'classic', paper: 'A4', orientation: 'portrait' },
    palette: {
      paper: '#f4f1ea',
      ink: '#1d1d1b',
      accent: '#1d1d1b',
      stopFill: '#ffffff',
      stopStroke: '#1d1d1b',
    },
    fonts: { title: 'bebas-neue', body: 'inter' },
    fontsChosenByUser: false,
    text: { title: 'Pocket lines', subtitle: '' },
    style: {
      lineWidth: 8,
      lineGap: 2,
      dot: { shape: 'circle', size: 14, fill: null, stroke: null },
      labelSize: 18,
    },
    stickers: [],
    view: { center: [13.4, 52.5], zoom: 10, bearing: 0 },
  };
  return JSON.stringify({ format: 'transit-life-poster', poster, assets: [] });
}

/** Saves the poster in this browser the way a person would: importing its file on a computer. */
async function savePoster(page: Page) {
  await page.goto('/editor?new=1&background=plain');
  await page.getByTestId('import-file-input').setInputFiles({
    name: 'pocket.transit-life.json',
    mimeType: 'application/json',
    buffer: Buffer.from(posterFile()),
  });
  await expect(page.getByRole('heading', { level: 1, name: /Pocket poster/ })).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
}

test.describe('on a phone', () => {
  test.describe.configure({ timeout: 90_000 });

  test('the list, a poster to look at, and Export work; editing is a choice', async ({ page }) => {
    await savePoster(page);
    await page.setViewportSize(PHONE);

    // The home page lists the poster.
    await page.goto('/');
    const list = page.getByRole('list', { name: 'Saved posters' });
    await expect(list.getByRole('link', { name: 'Pocket poster' })).toBeVisible();
    await list.getByRole('link', { name: 'Pocket poster' }).click();

    // It opens to look at, with the note, and without the editing panels.
    const note = page.getByTestId('phone-note');
    await expect(note).toBeVisible();
    await expect(note).toContainText('best on a tablet or computer');
    await expect(page.getByTestId('poster-view')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Steps' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Undo/ })).toBeHidden();
    await expect(page.getByTestId('poster-view').locator('[data-routes-drawn="1"]')).toBeVisible({
      timeout: 30_000,
    });

    // Export works from here.
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export for print' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('radio', { name: '150 dpi' }).check();
    await dialog.getByRole('button', { name: 'Export PNG' }).click();
    await expect(dialog.getByRole('link', { name: 'Download PNG' })).toBeVisible({
      timeout: 60_000,
    });
    await dialog.getByRole('button', { name: 'Close' }).first().click();

    // Nothing changed by looking.
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

    // "Edit anyway" brings the editor back.
    await note.getByRole('button', { name: 'Edit anyway' }).click();
    await expect(page.getByRole('navigation', { name: 'Steps' })).toBeVisible();
    await expect(page.getByTestId('phone-note')).toHaveCount(0);
  });

  test('a tablet gets the whole editor, with no note', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/editor?new=1&background=plain');
    await expect(page.getByRole('heading', { name: 'Where do you ride?' })).toBeVisible();
    await expect(page.getByTestId('phone-note')).toHaveCount(0);
  });
});
