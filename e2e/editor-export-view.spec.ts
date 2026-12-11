// The print shows the map the editor shows: zoom and pan the map (at another preview zoom too),
// export, and compare where the lines sit in the file with a screenshot of the poster. Before
// the fix, a wheel zoom was never saved (deck.gl's zoom flag stayed set), so the print showed the
// old view. Sample Berlin U-Bahn, plain background, no network.
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Where `[r, g, b]` pixels sit inside `area` of a PNG, as fractions of the whole image. */
async function extentOf(
  page: Page,
  png: Buffer,
  rgb: readonly [number, number, number],
  area: { x: number; y: number; width: number; height: number },
) {
  return page.evaluate(
    async ({ base64, color, area: a }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const w = 500;
      const h = Math.round((w * bitmap.height) / bitmap.width);
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      let [x0, y0, x1, y1, n] = [w, h, -1, -1, 0];
      for (let y = Math.ceil(a.y * h); y < Math.floor((a.y + a.height) * h); y += 1) {
        for (let x = Math.ceil(a.x * w); x < Math.floor((a.x + a.width) * w); x += 1) {
          const i = (y * w + x) * 4;
          const d =
            Math.abs((data[i] ?? 0) - color[0]) +
            Math.abs((data[i + 1] ?? 0) - color[1]) +
            Math.abs((data[i + 2] ?? 0) - color[2]);
          if (d > 60) continue;
          n += 1;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
      }
      return { left: x0 / w, top: y0 / h, right: x1 / w, bottom: y1 / h, pixels: n };
    },
    { base64: png.toString('base64'), color: rgb, area },
  );
}

const U2: [number, number, number] = [0xda, 0x42, 0x1e];
const U7: [number, number, number] = [0x00, 0x99, 0xd6];

test('the print keeps the zoom and pan set in the editor', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/editor?new=1&background=plain');
  await page
    .getByTestId('sample-networks')
    .getByRole('button', { name: /Berliner Verkehrsbetriebe/ })
    .click();
  const routes = page.getByRole('list', { name: 'Routes of Berliner Verkehrsbetriebe' });
  for (const name of ['U2', 'U6', 'U7']) {
    const box = routes.getByRole('checkbox', { name: new RegExp(`Metro ${name}$`) });
    // oxlint-disable-next-line no-await-in-loop -- one route at a time, as a person ticks them
    await box.click();
    // oxlint-disable-next-line no-await-in-loop -- see above
    await expect(box).toBeChecked({ timeout: 15_000 });
  }
  const view = page.getByTestId('poster-view');
  const facts = view.getByText(/\d+ LINES · /i);
  await expect(facts).toBeVisible();
  const fitted = await facts.innerText();

  // At a 200 % preview: zoom the map in with the wheel and drag it a little.
  await page.getByRole('button', { name: 'Zoom in the preview' }).click();
  await page.getByRole('button', { name: 'Zoom in the preview' }).click();
  const canvas = view.locator('canvas').first();
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no map');
  const cx = box.x + Math.min(box.width, 400) / 2;
  const cy = box.y + Math.min(box.height, 400) / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -150);
  // The settled view reaches the document: the facts line's center changes with it.
  await expect(facts).not.toHaveText(fitted, { timeout: 5000 });
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 30, cy + 20, { steps: 5 });
  await page.mouse.up();
  const zoomed = await facts.innerText();
  await expect(facts).not.toHaveText(zoomed, { timeout: 5000 });

  // Back to fitting the window: the preview's size is not part of the poster.
  await page.getByRole('button', { name: /^Preview at \d+%/ }).click();
  await expect(view.locator('[data-routes-drawn="3"]')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const shot = await view.screenshot();
  const posterBox = await view.boundingBox();
  const mapBox = await view.locator('canvas').first().boundingBox();
  if (!posterBox || !mapBox) throw new Error('no boxes');
  const mapArea = {
    x: (mapBox.x - posterBox.x) / posterBox.width,
    y: (mapBox.y - posterBox.y) / posterBox.height,
    width: mapBox.width / posterBox.width,
    height: mapBox.height / posterBox.height,
  };

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export for print' });
  await dialog.getByRole('radio', { name: 'A4' }).check();
  await dialog.getByRole('radio', { name: '150 dpi' }).check();
  await dialog.getByRole('button', { name: 'Export PNG' }).click();
  const link = dialog.getByRole('link', { name: 'Download PNG' });
  await expect(link).toBeVisible({ timeout: 90_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  const file = await readFile(await download.path());

  const extents = await Promise.all(
    [U2, U7].map(async (color) => ({
      onScreen: await extentOf(page, shot, color, mapArea),
      inPrint: await extentOf(page, file, color, mapArea),
    })),
  );
  for (const { onScreen, inPrint } of extents) {
    expect(onScreen.pixels).toBeGreaterThan(50);
    expect(inPrint.pixels).toBeGreaterThan(50);
    // The same part of each line, in the same place (within 2 % of the poster).
    for (const side of ['left', 'top', 'right', 'bottom'] as const) {
      expect(Math.abs(onScreen[side] - inPrint[side])).toBeLessThan(0.02);
    }
  }
});
