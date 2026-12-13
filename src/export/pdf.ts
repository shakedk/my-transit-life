// The PDF: one page at the paper's exact size, the poster as one image filling it, and its text
// again as invisible, selectable text over the picture (like a scanned book's OCR layer), so the
// title can be searched and copied.
//
// The image is written as the encoder made it, never decoded or compressed again: an image
// XObject with /FlateDecode and PNG prediction (/Predictor 15), the same bytes as the PNG's IDAT.
// The page is exactly the paper (A4 = 595.28 × 841.89 pt), so the image prints at the export DPI;
// a print-shop file's page is the paper plus its slug, with a TrimBox and a BleedBox.
// Why the title is not vector text: the poster fonts are variable fonts, and embedding one at a
// weight needs instancing that pdf-lib's font kit (unmaintained since 2020) cannot do. A raster
// title at 150–300 dpi prints sharp; see docs/v2/notes/phase3-export.md.

import {
  beginText,
  concatTransformationMatrix,
  drawObject,
  endText,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  StandardFonts,
  TextRenderingMode,
} from '@cantoo/pdf-lib';
import type { Orientation, PaperSize } from '@/domain/paper';
import { POSTER_WIDTH_UNITS } from '@/domain/paper';
import { mmToPoints, pagePoints } from './plan';

/** A line of text on the poster, in poster units (x is the left edge, y the baseline). */
export interface TextRun {
  text: string;
  x: number;
  baseline: number;
  /** Font size. */
  size: number;
  /** The width the poster's font gives it (the invisible text is stretched to match). */
  width: number;
}

export interface PdfInput {
  /** Image size in pixels. */
  width: number;
  height: number;
  paper: PaperSize;
  orientation: Orientation;
  /** The encoder's zlib stream (PNG-filtered RGB rows). */
  zlib: readonly Uint8Array[];
  title: string;
  /** Credits and a description (the document's Subject). */
  subject?: string | undefined;
  keywords?: readonly string[] | undefined;
  /** Text to lay invisibly over the image. */
  textRuns?: readonly TextRun[] | undefined;
  /** For reproducible files in tests. */
  date?: Date | undefined;
  /**
   * A print-shop file: the image is the trim plus `slugMm` on every side; the page is as big,
   * with its TrimBox on the paper and its BleedBox `bleedMm` beyond it (plan.ts PRINT_SHOP).
   */
  printShop?: { slugMm: number; bleedMm: number } | null | undefined;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  if (parts.length === 1 && parts[0]) return parts[0];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Keeps the characters a standard PDF font can encode (others become '?'). */
function encodable(text: string, supported: ReadonlySet<number>): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    out += supported.has(code) ? ch : '?';
  }
  return out;
}

/** Builds the PDF file (see the top of the file). */
export async function buildPdf(input: PdfInput): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height } = input;
  const paper = pagePoints(input.paper, input.orientation);
  const slug = mmToPoints(input.printShop?.slugMm ?? 0);
  const bleed = mmToPoints(input.printShop?.bleedMm ?? 0);
  const page = { width: paper.width + 2 * slug, height: paper.height + 2 * slug };
  const doc = await PDFDocument.create();
  const date = input.date ?? new Date();
  doc.setTitle(input.title || 'Transit Life poster', { showInWindowTitleBar: true });
  doc.setCreator('Transit Life');
  doc.setProducer('Transit Life (pdf-lib)');
  if (input.subject) doc.setSubject(input.subject);
  if (input.keywords && input.keywords.length > 0) doc.setKeywords([...input.keywords]);
  doc.setCreationDate(date);
  doc.setModificationDate(date);
  doc.setLanguage('en');

  const pdfPage = doc.addPage([page.width, page.height]);
  if (input.printShop) {
    // Where the poster is cut, and how far its printing runs past the cut.
    pdfPage.setTrimBox(slug, slug, paper.width, paper.height);
    pdfPage.setBleedBox(
      slug - bleed,
      slug - bleed,
      paper.width + 2 * bleed,
      paper.height + 2 * bleed,
    );
  }
  const image = doc.context.stream(concat(input.zlib), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    ColorSpace: 'DeviceRGB',
    BitsPerComponent: 8,
    Filter: 'FlateDecode',
    DecodeParms: { Predictor: 15, Colors: 3, BitsPerComponent: 8, Columns: width },
    Interpolate: false,
  });
  const imageName = pdfPage.node.newXObject('Poster', doc.context.register(image));
  pdfPage.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(page.width, 0, 0, page.height, 0, 0),
    drawObject(imageName),
    popGraphicsState(),
  );

  const runs = (input.textRuns ?? []).filter((r) => r.text.trim().length > 0 && r.size > 0);
  if (runs.length > 0) {
    const font = doc.embedStandardFont(StandardFonts.Helvetica);
    const supported = new Set(font.getCharacterSet());
    const fontName = pdfPage.node.newFontDictionary('Text', font.ref);
    const k = paper.width / POSTER_WIDTH_UNITS;
    for (const run of runs) {
      const text = encodable(run.text, supported);
      const size = run.size * k;
      const natural = font.widthOfTextAtSize(text, size);
      const squeeze =
        natural > 0 ? Math.max(10, Math.min(1000, ((run.width * k) / natural) * 100)) : 100;
      pdfPage.pushOperators(
        beginText(),
        setFontAndSize(fontName, size),
        setTextRenderingMode(TextRenderingMode.Invisible),
        setCharacterSqueeze(squeeze),
        setTextMatrix(1, 0, 0, 1, slug + run.x * k, page.height - slug - run.baseline * k),
        showText(font.encodeText(text)),
        endText(),
      );
    }
  }
  const bytes = await doc.save({ useObjectStreams: false });
  // pdf-lib returns a view of a plain ArrayBuffer; say so without copying tens of megabytes.
  return bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
}
