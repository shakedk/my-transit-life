// Measures text with a canvas, for fit-frame.ts. The export painter (phase 3) uses the same
// function, so line breaks match between the screen and the printed file. Call it only after
// the fonts have loaded (use-fonts.ts), or the fallback font's widths are cached instead.

import { graphemes, type FontSpec, type Measure } from './fit-frame';

/** Text is measured at this size and scaled: widths are linear in the font size. */
const REFERENCE_SIZE = 100;
const MAX_CACHE = 5000;

let context: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

function getContext(): CanvasRenderingContext2D | null {
  if (context) return context;
  if (typeof document === 'undefined') return null;
  context = document.createElement('canvas').getContext('2d');
  return context;
}

/** A canvas-backed Measure (letter spacing added per character, as CSS and canvas do). */
export const canvasMeasure: Measure = (text: string, font: FontSpec): number => {
  const key = `${font.weight}|${font.family}|${text}`;
  let width = cache.get(key);
  if (width === undefined) {
    const ctx = getContext();
    if (ctx) {
      ctx.font = `${font.weight} ${REFERENCE_SIZE}px ${font.family}`;
      width = ctx.measureText(text).width;
    } else {
      width = graphemes(text).length * REFERENCE_SIZE * 0.55;
    }
    if (cache.size > MAX_CACHE) cache.clear();
    cache.set(key, width);
  }
  return (width * font.size) / REFERENCE_SIZE + font.tracking * font.size * graphemes(text).length;
};

/** Forgets measured widths (call when fonts finish loading after a measurement). */
export function clearMeasureCache(): void {
  cache.clear();
}
