// Print export from the real editor: a poster made from a bundled sample network on the plain
// background, exported with the top bar's Export button as an A4 PNG and an A4 PDF, both
// downloaded and read back.
import { readFile } from 'node:fs/promises';
import { PDFDocument } from '@cantoo/pdf-lib';
import type { Download, Page } from '@playwright/test';
import { decodePng } from '../src/export/testing/decode-png';
import { expect, test } from './fixtures';

async function download(page: Page, name: string): Promise<{ file: Download; bytes: Buffer }> {
  const dialog = page.getByRole('dialog', { name: 'Export for print' });
  const link = dialog.getByRole('link', { name });
  await expect(link).toBeVisible({ timeout: 90_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), link.click()]);
  return { file, bytes: await readFile(await file.path()) };
}

test('the top bar exports the poster as an A4 PNG and PDF', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/editor?new=1&background=plain');
  await page
    .getByTestId('sample-networks')
    .getByRole('button', { name: /Berliner Verkehrsbetriebe/ })
    .click();
  const routes = page.getByRole('list', { name: 'Routes of Berliner Verkehrsbetriebe' });
  const u1 = routes.getByRole('checkbox', { name: /Metro U1$/ });
  const u2 = routes.getByRole('checkbox', { name: /Metro U2$/ });
  await u1.click();
  await expect(u1).toBeChecked({ timeout: 15_000 });
  await u2.click();
  await expect(u2).toBeChecked({ timeout: 15_000 });
  await expect(page.getByTestId('poster-map')).toHaveAttribute('data-status', 'ready');

  await page.getByRole('banner').getByRole('button', { name: 'Export' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export for print' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: 'A4' }).check();
  await dialog.getByRole('radio', { name: '150 dpi' }).check();
  await expect(dialog.getByTestId('export-size')).toContainText('1,240 × 1,754 px');

  // Keys pressed in the dialog never edit the poster behind it.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(
    page.getByRole('list', { name: 'Routes on this poster' }).getByRole('listitem'),
  ).toHaveCount(2);

  await dialog.getByRole('button', { name: 'Export PNG' }).click();
  const png = await download(page, 'Download PNG');
  expect(png.file.suggestedFilename()).toMatch(/-a4-150dpi\.png$/);
  const image = decodePng(new Uint8Array(png.bytes));
  expect([image.width, image.height]).toEqual([1240, 1754]);
  expect(image.text['Title']).toBe('Berlin');
  expect(image.text['Copyright']).toContain('DELFI');

  await dialog.getByRole('radio', { name: 'PDF' }).check();
  await dialog.getByRole('button', { name: 'Export PDF' }).click();
  const pdf = await download(page, 'Download PDF');
  expect(pdf.file.suggestedFilename()).toMatch(/-a4-150dpi\.pdf$/);
  expect(pdf.bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  const doc = await PDFDocument.load(pdf.bytes, { updateMetadata: false });
  expect(doc.getPageCount()).toBe(1);
  const pageBox = doc.getPage(0).getMediaBox();
  expect(pageBox.width).toBeCloseTo(595.276, 2);
  expect(pageBox.height).toBeCloseTo(841.89, 2);

  // Closing the dialog leaves the editor as it was.
  await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Pick routes' })).toBeVisible();
});
