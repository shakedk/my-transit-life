import { inflateSync } from 'node:zlib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  type PDFObject,
} from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { ScanlineEncoder, unfilterRow } from './encoder';
import { buildPdf } from './pdf';

function encodeRgba(rgba: Uint8Array, width: number, height: number): Uint8Array[] {
  const parts: Uint8Array[] = [];
  const encoder = new ScanlineEncoder({ width, onData: (c) => parts.push(c) });
  encoder.pushRgba(rgba, height);
  encoder.finish();
  return parts;
}

function testImage(width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      rgba[i] = (x * 17) & 0xff;
      rgba[i + 1] = (y * 29) & 0xff;
      rgba[i + 2] = x === y ? 255 : 40;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

/** A content stream's operators as text. */
function decodeStream(s: PDFRawStream): string {
  const flate = s.dict.get(PDFName.of('Filter')) === PDFName.of('FlateDecode');
  const data = flate ? inflateSync(s.getContents()) : s.getContents();
  return new TextDecoder('latin1').decode(data);
}

const num = (o: PDFObject | undefined): number => (o instanceof PDFNumber ? o.asNumber() : NaN);

async function firstImage(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const page = doc.getPage(0);
  const resources = page.node.Resources();
  const xobjects = resources?.lookup(PDFName.of('XObject'), PDFDict);
  const key = xobjects?.keys()[0];
  if (!xobjects || !key) throw new Error('no image');
  const stream = xobjects.lookup(key);
  if (!(stream instanceof PDFRawStream)) throw new Error('the image is not a raw stream');
  return { doc, page, stream };
}

describe('the PDF for a print shop', () => {
  it('is the paper plus the slug, with the TrimBox on the paper and the BleedBox 3 mm out', async () => {
    const mm = 72 / 25.4;
    const bytes = await buildPdf({
      width: 24,
      height: 34,
      paper: 'A4',
      orientation: 'portrait',
      zlib: encodeRgba(testImage(24, 34), 24, 34),
      title: 'Print shop',
      printShop: { slugMm: 10, bleedMm: 3 },
      textRuns: [{ text: 'Berlin', x: 100, baseline: 200, size: 40, width: 120 }],
      date: new Date('2026-12-09T00:00:00Z'),
    });
    const { page } = await firstImage(bytes);
    const media = page.getMediaBox();
    expect(media.width).toBeCloseTo((210 + 20) * mm, 3);
    expect(media.height).toBeCloseTo((297 + 20) * mm, 3);
    const trim = page.getTrimBox();
    expect(trim.x).toBeCloseTo(10 * mm, 3);
    expect(trim.y).toBeCloseTo(10 * mm, 3);
    expect(trim.width).toBeCloseTo(595.276, 2);
    expect(trim.height).toBeCloseTo(841.89, 2);
    const bleed = page.getBleedBox();
    expect(bleed.x).toBeCloseTo(7 * mm, 3);
    expect(bleed.y).toBeCloseTo(7 * mm, 3);
    expect(bleed.width).toBeCloseTo((210 + 6) * mm, 3);
    expect(bleed.height).toBeCloseTo((297 + 6) * mm, 3);
    // The invisible text sits on the poster, which starts 10 mm in.
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((ref) => page.doc.context.lookup(ref))
        : [contents];
    const ops = streams
      .filter((st): st is PDFRawStream => st instanceof PDFRawStream)
      .map(decodeStream)
      .join('\n');
    const k = 595.276 / 1000;
    const tm = /1 0 0 1 ([\d.]+) ([\d.]+) Tm/.exec(ops);
    expect(Number(tm?.[1])).toBeCloseTo(10 * mm + 100 * k, 2);
    expect(Number(tm?.[2])).toBeCloseTo(media.height - 10 * mm - 200 * k, 2);
  });

  it('sets no TrimBox or BleedBox without the option (they default to the page)', async () => {
    const bytes = await buildPdf({
      width: 2,
      height: 3,
      paper: 'A3',
      orientation: 'landscape',
      zlib: encodeRgba(testImage(2, 3), 2, 3),
      title: 'Plain',
    });
    const { page } = await firstImage(bytes);
    expect(page.node.get(PDFName.of('TrimBox'))).toBeUndefined();
    expect(page.node.get(PDFName.of('BleedBox'))).toBeUndefined();
    expect(page.getTrimBox()).toEqual(page.getMediaBox());
  });
});

describe('the PDF', () => {
  it('has one page at the paper size with the image filling it', async () => {
    const width = 21;
    const height = 30;
    const rgba = testImage(width, height);
    const bytes = await buildPdf({
      width,
      height,
      paper: 'A4',
      orientation: 'portrait',
      zlib: encodeRgba(rgba, width, height),
      title: 'Berlin U-Bahn',
      subject: 'Data: test feed',
      keywords: ['transit', 'poster'],
      date: new Date('2026-12-09T00:00:00Z'),
    });
    expect(String.fromCharCode(...bytes.subarray(0, 5))).toBe('%PDF-');
    const { doc, page, stream } = await firstImage(bytes);
    expect(doc.getPageCount()).toBe(1);
    const box = page.getMediaBox();
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
    expect(box.width).toBeCloseTo(595.276, 2);
    expect(box.height).toBeCloseTo(841.89, 2);
    expect(doc.getTitle()).toBe('Berlin U-Bahn');
    expect(doc.getSubject()).toBe('Data: test feed');
    expect(doc.getCreator()).toBe('Transit Life');

    const dict = stream.dict;
    expect(num(dict.get(PDFName.of('Width')))).toBe(width);
    expect(num(dict.get(PDFName.of('Height')))).toBe(height);
    expect(dict.get(PDFName.of('Filter'))).toBe(PDFName.of('FlateDecode'));
    expect(dict.get(PDFName.of('ColorSpace'))).toBe(PDFName.of('DeviceRGB'));
    const parms = dict.lookup(PDFName.of('DecodeParms'), PDFDict);
    expect(num(parms.get(PDFName.of('Predictor')))).toBe(15);
    expect(num(parms.get(PDFName.of('Columns')))).toBe(width);
    expect(num(parms.get(PDFName.of('Colors')))).toBe(3);

    // The stream decodes (inflate, then PNG prediction) to the image's RGB.
    const raw = inflateSync(stream.getContents());
    const stride = width * 3;
    expect(raw.length).toBe(height * (stride + 1));
    let prev = new Uint8Array(stride);
    for (let y = 0; y < height; y += 1) {
      const out = new Uint8Array(stride);
      unfilterRow(raw.subarray(y * (stride + 1), (y + 1) * (stride + 1)), prev, out);
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        expect([out[x * 3], out[x * 3 + 1], out[x * 3 + 2]]).toEqual([
          rgba[i],
          rgba[i + 1],
          rgba[i + 2],
        ]);
      }
      prev = out;
    }
  });

  it('A0 landscape pages are 3370 × 2384 pt', async () => {
    const bytes = await buildPdf({
      width: 2,
      height: 1,
      paper: 'A0',
      orientation: 'landscape',
      zlib: encodeRgba(testImage(2, 1), 2, 1),
      title: '',
    });
    const { doc, page } = await firstImage(bytes);
    expect(page.getWidth()).toBeCloseTo(3370.394, 2);
    expect(page.getHeight()).toBeCloseTo(2383.937, 2);
    expect(doc.getTitle()).toBe('Transit Life poster');
  });

  it('lays the text over the image as invisible, selectable text', async () => {
    const bytes = await buildPdf({
      width: 2,
      height: 2,
      paper: 'A3',
      orientation: 'portrait',
      zlib: encodeRgba(testImage(2, 2), 2, 2),
      title: 'Kraków',
      textRuns: [
        { text: 'Kraków Łódź', x: 50, baseline: 100, size: 60, width: 400 },
        { text: '   ', x: 0, baseline: 0, size: 10, width: 10 },
      ],
    });
    const { doc, page } = await firstImage(bytes);
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
    const streams = refs
      .map((r) => (r ? doc.context.lookup(r) : undefined))
      .filter((s): s is PDFRawStream => s instanceof PDFRawStream);
    expect(streams.length).toBeGreaterThan(0);
    const ops = streams.map(decodeStream).join('\n');
    expect(ops).toContain('3 Tr');
    expect(ops).toContain('Tz');
    expect(ops.match(/BT/g)).toHaveLength(1);
    // "Kraków ?ód?": Ł and ź are not in the standard font, ó is.
    expect(ops).toContain('<4B72616BF377203FF3643F>');
  });
});
