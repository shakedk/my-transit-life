// Print export, end to end, on /dev/export (sample Berlin U-Bahn, plain background; the fixture
// blocks every other host). It exports real files in Chromium (SwiftShader WebGL) and reads them
// back in Node: PNG size, DPI and pixels; the PDF's page size and image; that the map is drawn;
// that a many-tile export matches a one-tile export (no seams); that Cancel cleans up; and that
// the dialog's Export and Download buttons work.
import { inflateSync } from 'node:zlib';
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import type { Page } from '@playwright/test';
import { unfilterRow } from '../src/export/encoder';
import { decodePng, type DecodedPng } from '../src/export/testing/decode-png';
import type { ExportRun, RunOptions as HandleOptions } from '../src/export/dev/ExportPreview';
import { expect, test } from './fixtures';

type RunOptions = Pick<
  HandleOptions,
  'format' | 'paper' | 'dpi' | 'tileSize' | 'screenLanes' | 'printShop'
>;

async function openPage(page: Page, query = 'layout=classic&sample=berlin-ubahn') {
  await page.goto(`/dev/export?${query}`);
  await page.waitForFunction(() => Boolean(window.transitLifeExport), null, { timeout: 30_000 });
}

async function run(page: Page, options: RunOptions): Promise<ExportRun & { file: Buffer }> {
  const result = await page.evaluate(async (o) => {
    const handle = window.transitLifeExport;
    if (!handle) throw new Error('no export handle');
    return handle.run(o);
  }, options);
  return { ...result, file: Buffer.from(result.base64, 'base64') };
}

const at = (png: DecodedPng, x: number, y: number): [number, number, number] => {
  const i = (y * png.width + x) * 3;
  return [png.rgb[i] ?? 0, png.rgb[i + 1] ?? 0, png.rgb[i + 2] ?? 0];
};

/** Pixels near `rgb` (sum of channel differences under 40). */
function countNear(png: DecodedPng, rgb: [number, number, number]): number {
  let n = 0;
  for (let i = 0; i < png.rgb.length; i += 3) {
    const d =
      Math.abs((png.rgb[i] ?? 0) - rgb[0]) +
      Math.abs((png.rgb[i + 1] ?? 0) - rgb[1]) +
      Math.abs((png.rgb[i + 2] ?? 0) - rgb[2]);
    if (d < 40) n += 1;
  }
  return n;
}

function distinctColors(png: DecodedPng): number {
  const colors = new Set<number>();
  for (let i = 0; i < png.rgb.length; i += 3) {
    colors.add(((png.rgb[i] ?? 0) << 16) | ((png.rgb[i + 1] ?? 0) << 8) | (png.rgb[i + 2] ?? 0));
  }
  return colors.size;
}

/** The PDF's page box and its one image, decoded to RGB. */
async function readPdf(bytes: Buffer) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const page = doc.getPage(0);
  const xobjects = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
  const key = xobjects?.keys()[0];
  const image = key ? xobjects?.lookup(key) : undefined;
  if (!(image instanceof PDFRawStream)) throw new Error('no image in the PDF');
  const num = (name: string): number => {
    const v = image.dict.get(PDFName.of(name));
    return v instanceof PDFNumber ? v.asNumber() : Number.NaN;
  };
  const width = num('Width');
  const height = num('Height');
  const raw = inflateSync(image.getContents());
  const stride = width * 3;
  const rgb = new Uint8Array(height * stride);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const out = rgb.subarray(y * stride, (y + 1) * stride);
    unfilterRow(raw.subarray(y * (stride + 1), (y + 1) * (stride + 1)), prev, out);
    prev = out;
  }
  return {
    doc,
    box: page.getMediaBox(),
    trimBox: page.getTrimBox(),
    bleedBox: page.getBleedBox(),
    pages: doc.getPageCount(),
    width,
    height,
    rgb,
  };
}

test.describe('print export', () => {
  // SwiftShader draws every tile in software: give each test room.
  test.describe.configure({ timeout: 120_000 });

  test('an A4 PNG has the paper’s pixel size and DPI, and the poster on it', async ({ page }) => {
    await openPage(page);
    const result = await run(page, { format: 'png', paper: 'A4', dpi: 150 });
    expect(result.type).toBe('image/png');
    expect(result.warnings).toEqual([]);
    expect(result.leftovers).toBe(0);
    // Progress only moves forward and ends at 1.
    expect(result.progress.every((v, i, a) => i === 0 || v >= (a[i - 1] ?? 0))).toBe(true);
    expect(result.progress.at(-1)).toBe(1);

    const png = decodePng(new Uint8Array(result.file));
    expect([png.width, png.height]).toEqual([1240, 1754]);
    expect(png.ppm).toBe(Math.round(150 / 0.0254));
    expect(png.text['Title']).toBe('Berlin U-Bahn');
    expect(png.text['Copyright']).toContain('DELFI');
    // Not blank: the paper in the corner, many colors, and the lines in their own colors.
    expect(at(png, 3, 3)).toEqual([0xf6, 0xf3, 0xec]);
    expect(distinctColors(png)).toBeGreaterThan(200);
    expect(countNear(png, [0xda, 0x42, 0x1e])).toBeGreaterThan(500); // U2 red
    expect(countNear(png, [0x00, 0x99, 0xd6])).toBeGreaterThan(500); // U7 blue
  });

  test('an A4 PDF is one page of A4 with the same image filling it', async ({ page }) => {
    await openPage(page);
    const pdfRun = await run(page, { format: 'pdf', paper: 'A4', dpi: 150 });
    expect(pdfRun.type).toBe('application/pdf');
    expect(pdfRun.file.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const pdf = await readPdf(pdfRun.file);
    expect(pdf.pages).toBe(1);
    expect(pdf.box.width).toBeCloseTo(595.276, 2);
    expect(pdf.box.height).toBeCloseTo(841.89, 2);
    expect([pdf.width, pdf.height]).toEqual([1240, 1754]);
    expect(pdf.doc.getTitle()).toBe('Berlin U-Bahn');
    expect(pdf.doc.getSubject()).toContain('DELFI');

    const pngRun = await run(page, { format: 'png', paper: 'A4', dpi: 150 });
    const png = decodePng(new Uint8Array(pngRun.file));
    expect(Buffer.from(pdf.rgb).equals(Buffer.from(png.rgb))).toBe(true);
  });

  test('a many-tile export matches a one-tile export: no seams', async ({ page }) => {
    await openPage(page);
    const tiled = await run(page, { format: 'png', paper: 'A4', dpi: 100, tileSize: 256 });
    const whole = await run(page, { format: 'png', paper: 'A4', dpi: 100, tileSize: 4096 });
    expect(tiled.tiles).toBeGreaterThan(8);
    expect(whole.tiles).toBe(1);
    const a = decodePng(new Uint8Array(tiled.file));
    const b = decodePng(new Uint8Array(whole.file));
    expect([a.width, a.height]).toEqual([b.width, b.height]);
    // The tiles' inner size at 100 dpi (ratio 1): 256 − 2 × 8 px overlap.
    const inner = 240;
    let differing = 0;
    let onSeams = 0;
    for (let y = 0; y < a.height; y += 1) {
      for (let x = 0; x < a.width; x += 1) {
        const i = (y * a.width + x) * 3;
        let d = 0;
        for (let c = 0; c < 3; c += 1)
          d = Math.max(d, Math.abs((a.rgb[i + c] ?? 0) - (b.rgb[i + c] ?? 0)));
        if (d <= 2) continue;
        differing += 1;
        const nearSeam =
          x % inner <= 1 || x % inner >= inner - 1 || y % inner <= 1 || y % inner >= inner - 1;
        if (nearSeam) onSeams += 1;
      }
    }
    expect(differing / (a.width * a.height)).toBeLessThan(1e-4);
    expect(onSeams).toBeLessThanOrEqual(4);
  });

  test('handed the preview’s lanes, the print draws them as they are', async ({ page }) => {
    await openPage(page);
    await page.waitForFunction(() => window.transitLifeExport?.lanesReady() === true, null, {
      timeout: 30_000,
    });
    const screen = await run(page, { format: 'png', paper: 'A4', dpi: 100, screenLanes: true });
    expect(screen.lanesGiven).toBe(true);
    // No "laid out again" warning: the preview's lanes fit the print and were used.
    expect(screen.warnings).toEqual([]);
    const own = await run(page, { format: 'png', paper: 'A4', dpi: 100 });
    expect(own.lanesGiven).toBe(false);
    // The same poster either way (braid lays a fresh poster out as the preview did).
    const a = decodePng(new Uint8Array(screen.file));
    const b = decodePng(new Uint8Array(own.file));
    expect([a.width, a.height]).toEqual([b.width, b.height]);
    let differing = 0;
    for (let i = 0; i < a.rgb.length; i += 3) {
      let d = 0;
      for (let c = 0; c < 3; c += 1)
        d = Math.max(d, Math.abs((a.rgb[i + c] ?? 0) - (b.rgb[i + c] ?? 0)));
      if (d > 24) differing += 1;
    }
    expect(differing / (a.width * a.height)).toBeLessThan(1e-3);
    expect(countNear(a, [0xda, 0x42, 0x1e])).toBeGreaterThan(300); // U2 red
  });

  test('a print-shop PNG has 3 mm of bleed and crop marks around the A4 trim', async ({ page }) => {
    await openPage(page);
    const result = await run(page, { format: 'png', paper: 'A4', dpi: 100, printShop: true });
    expect(result.warnings).toEqual([]);
    const png = decodePng(new Uint8Array(result.file));
    // A4 at 100 dpi is 827 × 1169 px; the slug is 10 mm (39 px) and the bleed 3 mm (12 px).
    expect([png.width, png.height]).toEqual([827 + 78, 1169 + 78]);
    expect([result.width, result.height]).toEqual([png.width, png.height]);
    expect(png.ppm).toBe(Math.round(100 / 0.0254));
    expect(png.text['Comment']).toContain('3 mm bleed');
    const paper: [number, number, number] = [0xf6, 0xf3, 0xec];
    const white: [number, number, number] = [255, 255, 255];
    expect(at(png, 2, 2)).toEqual(white); // the slug
    expect(at(png, 39 - 14, 600)).toEqual(white); // just outside the bleed
    expect(at(png, 39 - 6, 600)).toEqual(paper); // in the bleed: the paper runs on
    expect(at(png, 39 + 6, 600)).toEqual(paper); // on the poster
    // Crop marks on the trim lines, in the slug: above the top-left corner, left of it.
    expect(at(png, 39, 10)).toEqual([0, 0, 0]);
    expect(at(png, 10, 39)).toEqual([0, 0, 0]);
    expect(at(png, 39 + 827, 1169 + 78 - 10)).toEqual([0, 0, 0]);
    expect(at(png, 39, 39 - 13)).toEqual(white); // marks stay clear of the bleed

    const pdfRun = await run(page, { format: 'pdf', paper: 'A4', dpi: 100, printShop: true });
    const pdf = await readPdf(pdfRun.file);
    const mm = 72 / 25.4;
    expect(pdf.box.width).toBeCloseTo(230 * mm, 2);
    expect(pdf.box.height).toBeCloseTo(317 * mm, 2);
    expect(pdf.trimBox.x).toBeCloseTo(10 * mm, 2);
    expect(pdf.trimBox.width).toBeCloseTo(595.276, 2);
    expect(pdf.trimBox.height).toBeCloseTo(841.89, 2);
    expect(pdf.bleedBox.x).toBeCloseTo(7 * mm, 2);
    expect(pdf.bleedBox.width).toBeCloseTo(216 * mm, 2);
    expect([pdf.width, pdf.height]).toEqual([png.width, png.height]);
    expect(Buffer.from(pdf.rgb).equals(Buffer.from(png.rgb))).toBe(true);
  });

  test('a full-bleed map runs on into the bleed in a print-shop file', async ({ page }) => {
    await openPage(page, 'layout=full-bleed&sample=berlin-ubahn');
    const result = await run(page, { format: 'png', paper: 'A4', dpi: 100, printShop: true });
    const png = decodePng(new Uint8Array(result.file));
    const map = at(png, 39 + 4, 300);
    expect(map).not.toEqual([0xf6, 0xf3, 0xec]);
    expect(at(png, 39 - 6, 300)).toEqual(map); // the map's background, in the bleed
    expect(at(png, 39 - 14, 300)).toEqual([255, 255, 255]);
  });

  test('cancel stops the export and removes the offscreen map', async ({ page }) => {
    await openPage(page);
    const result = await page.evaluate(() => {
      const handle = window.transitLifeExport;
      if (!handle) throw new Error('no export handle');
      return handle.cancelAfter({ format: 'png', paper: 'A3', dpi: 150, tileSize: 512 }, 1);
    });
    expect(result).toEqual({ error: 'AbortError', leftovers: 0 });
  });

  test('the dialog exports a PNG and offers it for download', async ({ page }) => {
    await openPage(page);
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export for print' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('radio', { name: 'A4' }).check({ timeout: 10_000 });
    await dialog.getByRole('radio', { name: '150 dpi' }).check({ timeout: 10_000 });
    await expect(dialog.getByTestId('export-size')).toContainText('1,240 × 1,754 px');
    await expect(dialog.getByTestId('export-size')).toContainText('210 × 297 mm at 150 dpi');
    // "Print shop" adds the 10 mm slug (bleed and crop marks) on every side.
    const shop = dialog.getByRole('switch', { name: /Print shop/ });
    await shop.check();
    await expect(dialog.getByTestId('export-size')).toContainText('1,358 × 1,872 px');
    await expect(dialog.getByTestId('export-size')).toContainText('3 mm bleed');
    await shop.uncheck();
    await expect(dialog.getByTestId('export-size')).toContainText('1,240 × 1,754 px');
    await dialog.getByRole('button', { name: 'Export PNG' }).click();
    const link = dialog.getByRole('link', { name: 'Download PNG' });
    await expect(link).toBeVisible({ timeout: 90_000 });
    await expect(dialog).toContainText('berlin-u-bahn-a4-150dpi.png');
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    expect(download.suggestedFilename()).toBe('berlin-u-bahn-a4-150dpi.png');
    const path = await download.path();
    const { readFile } = await import('node:fs/promises');
    const png = decodePng(new Uint8Array(await readFile(path)));
    expect([png.width, png.height]).toEqual([1240, 1754]);

    // A thumbnail of the file, made from the same pixels.
    const thumbnail = dialog.getByTestId('export-thumbnail');
    await expect(thumbnail).toBeVisible();
    const thumb = await thumbnail.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set<number>();
      for (let i = 0; i < data.length; i += 4) {
        colors.add(((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0));
      }
      return { width: img.naturalWidth, height: img.naturalHeight, colors: colors.size };
    });
    expect(thumb.width).toBe(360);
    expect(thumb.height).toBe(Math.round((360 * 1754) / 1240));
    expect(thumb.colors).toBeGreaterThan(50);

    // Preview opens the file itself in a new tab, from a blob: URL.
    const preview = dialog.getByRole('link', { name: 'Preview PNG' });
    const href = (await preview.getAttribute('href')) ?? '';
    expect(href).toMatch(/^blob:/);
    expect(await preview.getAttribute('target')).toBe('_blank');
    const [tab] = await Promise.all([page.context().waitForEvent('page'), preview.click()]);
    await tab.waitForLoadState();
    expect(tab.url()).toBe(href);
    const shown = await tab.evaluate(async () => {
      const img = document.querySelector('img');
      await img?.decode();
      return [img?.naturalWidth, img?.naturalHeight];
    });
    expect(shown).toEqual([1240, 1754]);
    await tab.close();

    // Closing the dialog revokes the file's URL.
    const loads = (url: string) =>
      page.evaluate(
        (u) =>
          new Promise<boolean>((resolve) => {
            const img = new Image();
            img.addEventListener('load', () => resolve(true));
            img.addEventListener('error', () => resolve(false));
            img.src = u;
          }),
        url,
      );
    expect(await loads(href)).toBe(true);
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(dialog).toBeHidden();
    expect(await loads(href)).toBe(false);
  });

  test('a PDF export has a thumbnail and a preview link too', async ({ page }) => {
    await openPage(page);
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export for print' });
    await dialog.getByRole('radio', { name: 'PDF' }).check({ timeout: 10_000 });
    await dialog.getByRole('radio', { name: 'A4' }).check();
    await dialog.getByRole('radio', { name: '150 dpi' }).check();
    await dialog.getByRole('button', { name: 'Export PDF' }).click();
    await expect(dialog.getByRole('link', { name: 'Download PDF' })).toBeVisible({
      timeout: 90_000,
    });
    await expect(dialog.getByTestId('export-thumbnail')).toBeVisible();
    // Preview opens the very file Download saves (a blob: URL), a PDF.
    const href = await dialog.getByRole('link', { name: 'Preview PDF' }).getAttribute('href');
    expect(href).toMatch(/^blob:/);
    const download = dialog.getByRole('link', { name: 'Download PDF' });
    expect(await download.getAttribute('href')).toBe(href);
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    const { readFile } = await import('node:fs/promises');
    const bytes = await readFile(await file.path());
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
