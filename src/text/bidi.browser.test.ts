// Runs in real Chromium: checks toVisualOrder against the browser's own bidi algorithm, and that
// canvas text (the export's frame painter) needs no reordering. A line drawn by canvas fillText
// in logical order, with the line's direction, must look exactly like our visual-order string
// drawn with a left-to-right override (which turns the browser's reordering off).
import { beforeAll, describe, expect, it } from 'vitest';
import '@/fonts/load-fonts';
import { toVisualOrder } from './bidi';
import { HEBREW_FONT_FAMILY } from './fonts';

const FONT = `600 28px ${HEBREW_FONT_FAMILY}, sans-serif`;
const LRO = String.fromCodePoint(0x202d);
const PDF = String.fromCodePoint(0x202c);
const W = 560;
const H = 44;

/** A line of text drawn on a white canvas, as RGBA. */
function draw(text: string, direction: CanvasDirection): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.font = FONT;
  ctx.direction = direction;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000000';
  ctx.fillText(text, 8, H / 2);
  return ctx.getImageData(0, 0, W, H).data;
}

/** Pixels whose channels differ by more than `tolerance`. */
function differing(a: Uint8ClampedArray, b: Uint8ClampedArray, tolerance = 8): number {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      if (Math.abs((a[i + c] ?? 0) - (b[i + c] ?? 0)) > tolerance) {
        n += 1;
        break;
      }
    }
  }
  return n;
}

const inked = (a: Uint8ClampedArray): number => differing(a, draw('', 'ltr'));

// Each line with the direction the browser gives it with dir="auto" (its first strong letter).
const LINES: [string, CanvasDirection][] = [
  ['שלום', 'rtl'],
  ['10-בת ים', 'rtl'],
  ['ת.רק"ל הקוממיות/דרך בגין', 'rtl'],
  ['תחנה מרכזית (קומה 6)', 'rtl'],
  ['קו 10 (לילה)', 'rtl'],
  ['עזריאלי Azrieli', 'rtl'],
  ['Tel Aviv תל אביב', 'ltr'],
  ['S+U Alexanderplatz', 'ltr'],
];

beforeAll(async () => {
  await document.fonts.load(FONT, LINES.map(([text]) => text).join(''));
});

describe('toVisualOrder against the browser', () => {
  it.each(LINES)('%s: our order is the browser’s', (text, direction) => {
    const browser = draw(text, direction);
    expect(inked(browser)).toBeGreaterThan(100);
    const ours = draw(`${LRO}${toVisualOrder(text)}${PDF}`, 'ltr');
    expect(differing(browser, ours)).toBe(0);
  });

  it('canvas text is already reordered by the browser: never reorder it again', () => {
    const text = 'תחנה מרכזית';
    const once = draw(text, 'ltr');
    const twice = draw(toVisualOrder(text), 'ltr');
    expect(differing(once, twice)).toBeGreaterThan(100);
  });
});
