// The editor's frame at desktop and tablet sizes: it never scrolls as a page (in any step, with
// the wheel over the canvas or a control scrolled into view), the properties panel never covers
// the poster, and the top bar's controls never overlap.
/* oxlint-disable no-await-in-loop -- browser steps run one after another, on purpose */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
] as const;

const step = (page: Page, n: number) =>
  page.getByRole('button', { name: new RegExp(`^Step ${n}:`) });

async function pageScroll(page: Page) {
  return page.evaluate(() => ({
    overflow: document.documentElement.scrollHeight - window.innerHeight,
    scrollY: window.scrollY,
  }));
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('not on screen');
  return b;
}

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;

/** A poster with two routes of the BVG sample. */
async function sampleWithRoutes(page: Page) {
  await page.goto('/editor?new=1&background=plain');
  await page
    .getByTestId('sample-networks')
    .getByRole('button', { name: /Berliner Verkehrsbetriebe/ })
    .click();
  const routes = page.getByRole('list', { name: 'Routes of Berliner Verkehrsbetriebe' });
  for (const name of [/Metro U1$/, /Metro U2$/]) {
    const checkbox = routes.getByRole('checkbox', { name });
    await checkbox.click();
    await expect(checkbox).toBeChecked({ timeout: 15_000 });
  }
}

for (const size of SIZES) {
  test.describe(`at ${size.width} × ${size.height}`, () => {
    test.use({ viewport: size });

    test('the editor never scrolls as a page, in any step', async ({ page }) => {
      await sampleWithRoutes(page);
      for (const n of [1, 2, 3, 4, 5]) {
        await step(page, n).click();
        // The wheel over the gray canvas, and over the step rail.
        await page.mouse.move(size.width - 30, size.height / 2);
        await page.mouse.wheel(0, 2000);
        await page.mouse.move(20, size.height - 40);
        await page.mouse.wheel(0, 2000);
        expect(await pageScroll(page), `step ${n}`).toEqual({ overflow: 0, scrollY: 0 });
      }
      // A control far down the Style step, checked (the browser scrolls it into view).
      await step(page, 4).click();
      await page.getByRole('radio', { name: 'Midnight' }).check();
      await page.getByRole('slider', { name: 'Label size' }).focus();
      expect(await pageScroll(page)).toEqual({ overflow: 0, scrollY: 0 });
    });

    test('the properties panel never covers the poster, and the top bar fits', async ({ page }) => {
      await sampleWithRoutes(page);
      await step(page, 3).click();
      await page.getByTestId('stop-row').nth(2).getByRole('button').first().click();
      const inspector = page.getByTestId('inspector');
      await expect(inspector).toContainText('Stop');
      await expect(inspector).toBeVisible();
      // The drawer slides in and the poster shrinks to make room: judge the settled layout.
      await expect
        .poll(async () =>
          overlaps(await box(page.getByTestId('poster-view')), await box(inspector)),
        )
        .toBe(false);
      const poster = await box(page.getByTestId('poster-view'));
      expect(poster.width).toBeGreaterThan(200);

      // Top bar: name, badge, history, save status, file buttons and Export side by side.
      const bar = page.getByRole('banner');
      const parts = [
        bar.getByRole('button', { name: /rename/ }),
        bar.getByText('Sample data'),
        bar.getByRole('button', { name: /^Undo/ }),
        bar.getByRole('button', { name: /^Redo/ }),
        page.getByTestId('save-status'),
        bar.getByRole('button', { name: 'Import' }),
        bar.getByRole('button', { name: 'Save file' }),
        bar.getByRole('button', { name: 'Export' }),
      ];
      const boxes = await Promise.all(parts.map((p) => box(p)));
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          expect(overlaps(boxes[i]!, boxes[j]!), `top bar parts ${i} and ${j}`).toBe(false);
        }
        expect(boxes[i]!.x + boxes[i]!.width).toBeLessThanOrEqual(size.width);
      }

      // Escape clears the selection; on narrow screens the drawer closes and the poster grows.
      await page.keyboard.press('Escape');
      if (size.width <= 1180) {
        await expect(inspector).toBeHidden();
        await expect
          .poll(async () => (await box(page.getByTestId('poster-view'))).width)
          .toBeGreaterThan(poster.width);
        await page.getByRole('button', { name: 'Show properties' }).click();
        await expect(inspector).toContainText('Poster');
        await expect
          .poll(async () =>
            overlaps(await box(page.getByTestId('poster-view')), await box(inspector)),
          )
          .toBe(false);
        await page.getByRole('button', { name: 'Hide properties' }).click();
        await expect(inspector).toBeHidden();
      } else {
        await expect(inspector).toContainText('Poster');
      }
    });
  });
}

test('the preview zooms in and out, and the canvas scrolls instead of the page', async ({
  page,
}) => {
  await sampleWithRoutes(page);
  const poster = page.getByTestId('poster-view');
  const fitted = (await box(poster)).width;
  await page.getByRole('button', { name: 'Zoom in the preview' }).click();
  // (Scroll bars take a little of the canvas once it scrolls: hence not exactly 1.5× and 2×.)
  await expect.poll(async () => (await box(poster)).width).toBeGreaterThan(fitted * 1.35);
  await page.getByRole('button', { name: 'Zoom in the preview' }).click();
  await expect.poll(async () => (await box(poster)).width).toBeGreaterThan(fitted * 1.8);
  const canvas = page.getByTestId('poster-canvas');
  expect(await canvas.evaluate((el) => el.scrollHeight > el.clientHeight && el.scrollTop > 0)).toBe(
    true,
  );
  expect(await pageScroll(page)).toEqual({ overflow: 0, scrollY: 0 });
  await page.getByRole('button', { name: /Preview at 200%/ }).click();
  await expect.poll(async () => Math.round((await box(poster)).width)).toBe(Math.round(fitted));
});

test('a preview too small to draw the labels says so and zooms in', async ({ page }) => {
  await sampleWithRoutes(page);
  await step(page, 4).click();
  const size = page.getByRole('slider', { name: 'Label size' });
  await size.fill('6');
  const note = page.getByTestId('labels-too-small');
  await expect(note).toBeVisible();
  await note.getByRole('button', { name: 'Zoom in' }).click();
  await expect(note).toBeHidden();
  await expect(page.getByRole('button', { name: /Preview at \d+%/ })).toBeVisible();
});
