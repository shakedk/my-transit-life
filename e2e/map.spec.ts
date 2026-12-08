// The map and poster renderer, end to end, on the /dev/poster preview with the plain background
// (no tiles, no keys; the fixture blocks every other host). It checks that each layout's map is
// ready, that BraidLayer drew the routes (the map's data-routes-drawn and real route colors in
// the canvas), and that panning and sticker gestures report through the callbacks.
import { expect, test } from './fixtures';
import type { Locator, Page } from '@playwright/test';

/** Counts the screenshot's pixels near `rgb` and the number of distinct colors, in the page. */
async function pixelStats(page: Page, target: Locator, rgb: [number, number, number]) {
  const png = (await target.screenshot()).toString('base64');
  return page.evaluate(
    async ({ data, color }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { near: 0, colors: 0, total: 0 };
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
      let near = 0;
      const colors = new Set<number>();
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i] ?? 0;
        const g = pixels[i + 1] ?? 0;
        const b = pixels[i + 2] ?? 0;
        if (Math.abs(r - color[0]) + Math.abs(g - color[1]) + Math.abs(b - color[2]) < 40)
          near += 1;
        colors.add((r >> 4) * 256 + (g >> 4) * 16 + (b >> 4));
      }
      return { near, colors: colors.size, total: pixels.length / 4 };
    },
    { data: png, color: rgb },
  );
}

test.describe('poster preview on the plain background', () => {
  test('every layout draws its routes with transit-braid', async ({ page }) => {
    await page.goto('/dev/poster');
    const maps = page.getByTestId('poster-map');
    await expect(maps).toHaveCount(4);
    await Promise.all(
      (await maps.all()).map(async (map) => {
        await expect(map).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
        expect(Number(await map.getAttribute('data-routes-drawn'))).toBeGreaterThan(0);
        expect(await map.getAttribute('data-braid-problem')).toBeNull();
      }),
    );
    await expect(page.getByTestId('poster-view')).toHaveCount(4);
  });

  test('the map canvas is not blank: the U2 is drawn in its red', async ({ page }) => {
    await page.goto('/dev/poster?layout=swiss&shot=1&interactive=0');
    const map = page.getByTestId('poster-map');
    await expect(map).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
    await expect(map).toHaveAttribute('data-routes-drawn', '1');
    // Let the first frames after braid's answer reach the screen.
    await page.waitForTimeout(500);
    const stats = await pixelStats(page, map, [0xda, 0x42, 0x1e]);
    expect(stats.colors).toBeGreaterThan(8);
    expect(stats.near).toBeGreaterThan(stats.total * 0.003);
    // The frame around it: the line badge and the title are real text.
    // The title is fitted into lines: "Pankow –" and "Ruhleben".
    await expect(page.getByText('Ruhleben', { exact: true })).toBeVisible();
    await expect(page.getByText('transitlife.co')).toBeVisible();
  });

  test('panning the map reports the new view', async ({ page }) => {
    await page.goto('/dev/poster?layout=classic');
    const map = page.getByTestId('poster-map');
    await expect(map).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
    const box = await map.boundingBox();
    if (!box) throw new Error('no map box');
    // An empty corner of the map: the drag pans.
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 90, box.y + 70, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByText(/^View: /)).toBeVisible({ timeout: 5_000 });
  });

  test('stickers move by keyboard and by dragging, and report each change', async ({ page }) => {
    await page.goto('/dev/poster?layout=classic');
    await expect(page.getByTestId('poster-map')).toHaveAttribute('data-status', 'ready', {
      timeout: 60_000,
    });
    await page.getByRole('button', { name: 'Add sticker' }).click();
    const sticker = page.getByRole('button', { name: /^Sticker 1/ });
    await expect(sticker).toBeVisible();
    await sticker.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/^Sticker → x 0\.835/)).toBeVisible();
    const box = await sticker.boundingBox();
    if (!box) throw new Error('no sticker box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByText(/^Sticker → x 0\.[67]\d*,/)).toBeVisible();
    await expect(sticker).toHaveAttribute('aria-pressed', 'true');
  });
});
