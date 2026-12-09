// Right-to-left text (Hebrew, Arabic) for renderers with no bidi support of their own.
//
// Text is stored in logical order: the order it is typed and read. Browsers lay out DOM text and
// canvas fillText with the Unicode Bidirectional Algorithm, so Hebrew comes out right to left on
// its own. deck.gl's TextLayer does not: it draws the string's characters left to right as they
// are, so a Hebrew stop label would read backwards. toVisualOrder() runs the algorithm (bidi-js)
// and returns the characters in the order they appear on screen, left to right, with brackets
// mirrored, for exactly those renderers. Never pass its result to the DOM or a canvas: they would
// reorder it again.
//
// Arabic also needs glyph shaping (letters change form with their neighbours), which deck.gl
// does not do either; reordering alone leaves it in isolated forms (docs/v2/notes/rtl.md).

import bidiFactory, { type Bidi } from 'bidi-js';

/**
 * Strong right-to-left characters (Hebrew, Arabic, Syriac, Thaana, N'Ko and their presentation
 * forms; the RTL blocks of the supplementary planes) and the controls that start RTL text. A
 * string with none of them is already in visual order.
 */
const RTL =
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u200F\u202B\u202E\u2067\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Bidi formatting controls: they steer the algorithm, then have nothing to draw (UAX #9 X9). */
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Reordered strings kept, oldest dropped first: a poster has at most 1,000 stop labels. */
const MAX_CACHE = 2000;

/** A string in visual order, and whether it reads right to left (its first strong letter). */
interface Ordered {
  visual: string;
  rtl: boolean;
}

const cache = new Map<string, Ordered>();
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
let bidi: Bidi | null = null;

/** True when the text has right-to-left characters (and so needs reordering for deck.gl). */
export function hasRtl(text: string): boolean {
  return RTL.test(text);
}

/** One line in visual order. The base direction is the first strong character's (UAX #9 P2). */
function reorderLine(line: string, b: Bidi): Ordered {
  const levels = b.getEmbeddingLevels(line);
  const rtl = (levels.paragraphs[0]?.level ?? 0) % 2 === 1;
  const order = b.getReorderedIndices(line, levels);
  const mirrored = b.getMirroredCharactersMap(line, levels.levels);
  // Reversed runs keep each grapheme whole: a letter with its marks (niqqud) and surrogate
  // pairs stay in their logical order inside, and the cluster moves as one.
  const clusterAt = new Map<number, string>();
  const startOf = new Int32Array(line.length);
  for (const { index, segment } of segmenter.segment(line)) {
    clusterAt.set(index, segment);
    startOf.fill(index, index, index + segment.length);
  }
  const emitted = new Set<number>();
  let out = '';
  for (const i of order) {
    const start = startOf[i] ?? i;
    if (emitted.has(start)) continue;
    emitted.add(start);
    const cluster = clusterAt.get(start) ?? '';
    out += cluster.length === 1 ? (mirrored.get(start) ?? cluster) : cluster;
  }
  return { visual: out.replaceAll(BIDI_CONTROLS, ''), rtl };
}

/** Text with right-to-left characters, reordered line by line (memoized); null for the rest. */
function ordered(text: string): Ordered | null {
  if (!RTL.test(text)) return null;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  // Built on first use: the tables cost a few milliseconds, and most posters never need them.
  bidi ??= bidiFactory();
  const b = bidi;
  const lines = text
    .split('\n')
    .map((line) => (RTL.test(line) ? reorderLine(line, b) : { visual: line, rtl: false }));
  const result: Ordered = {
    visual: lines.map((l) => l.visual).join('\n'),
    rtl: lines[0]?.rtl ?? false,
  };
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(text, result);
  return result;
}

/**
 * `text` (logical order) in visual order, left to right, for a renderer without bidi support
 * (deck.gl's TextLayer). Text with no right-to-left characters comes back unchanged. Lines
 * (`\n`) are reordered one by one. Memoized.
 */
export function toVisualOrder(text: string): string {
  return ordered(text)?.visual ?? text;
}

/**
 * True when `text` reads right to left: its first strong letter (in its first line) is Hebrew,
 * Arabic or another RTL script, as with `dir="auto"`. `10-בת ים` is RTL, `Tel Aviv תל אביב` not.
 */
export function isRtlText(text: string): boolean {
  return ordered(text)?.rtl ?? false;
}

/** How many reordered strings are cached (tests). */
export function visualOrderCacheSize(): number {
  return cache.size;
}
