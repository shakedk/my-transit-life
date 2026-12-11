// Fits the frame's text into its boxes: picks the largest size that fits (down to the slot's
// minimum), wraps words greedily, and lays out the legend's entries in rows. It measures text
// through a function it is given, so the screen (a canvas measureText, measure.ts) and the export
// painter break lines at exactly the same places; tests pass a fake monospace measure.

import type { FrameItem, LegendEntry, PosterFrame, Rect, TextStyle } from './layout-spec';

export interface FontSpec {
  family: string;
  weight: number;
  /** Size in poster units (any unit works: widths come back in the same unit). */
  size: number;
  /** Letter spacing in em. */
  tracking: number;
}

/** Width of `text` set in `font`, in the font size's unit. */
export type Measure = (text: string, font: FontSpec) => number;

export interface FittedText {
  size: number;
  lines: string[];
}

const ELLIPSIS = '…';

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** The user-perceived characters of a string (accents and emoji stay whole). */
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

function fontOf(style: TextStyle, size: number): FontSpec {
  return { family: style.family, weight: style.weight, size, tracking: style.tracking };
}

/** The text as painted (uppercased when the style says so: both painters use this string). */
export function displayText(text: string, style: Pick<TextStyle, 'uppercase'>): string {
  return style.uppercase ? text.toLocaleUpperCase('en') : text;
}

/** Breaks a word that is too long on its own into pieces that fit `maxWidth`. */
function breakWord(word: string, maxWidth: number, font: FontSpec, measure: Measure): string[] {
  const pieces: string[] = [];
  let current = '';
  for (const ch of graphemes(word)) {
    if (current && measure(current + ch, font) > maxWidth) {
      pieces.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

/** Greedy word wrap into lines no wider than `maxWidth` (explicit newlines are kept). */
export function wrapText(
  text: string,
  maxWidth: number,
  font: FontSpec,
  measure: Measure,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    // Plain spaces only: a no-break space (U+00A0) keeps its neighbors on one line.
    for (const word of paragraph.split(/[ \t\r]+/).filter((w) => w.length > 0)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, font) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (measure(word, font) <= maxWidth) {
        line = word;
      } else {
        const pieces = breakWord(word, maxWidth, font, measure);
        line = pieces.pop() ?? '';
        lines.push(...pieces);
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function fits(lines: string[], size: number, style: TextStyle, height: number): boolean {
  return lines.length <= style.maxLines && lines.length * size * style.lineHeight <= height * 1.001;
}

/** Shortens `line` with an ellipsis until it fits `maxWidth`. */
function ellipsize(line: string, maxWidth: number, font: FontSpec, measure: Measure): string {
  let chars = graphemes(line);
  while (chars.length > 0 && measure(chars.join('').trimEnd() + ELLIPSIS, font) > maxWidth) {
    chars = chars.slice(0, -1);
  }
  return chars.join('').trimEnd() + ELLIPSIS;
}

/** The size search's steps (enough for a hundredth of a unit). */
const SIZE_STEPS = 14;

/**
 * The largest size (from style.size down to style.minSize) at which `text` wraps into at most
 * maxLines lines inside `box`. When even the minimum does not fit, the text is cut with an
 * ellipsis at maxLines, unless `options.whole`: then it keeps every word, in as many lines as the
 * box holds, shrinking below the minimum if it must (the data and map credits: a license can
 * require every word, and an incomplete credit's last words are the warning).
 */
export function fitText(
  text: string,
  style: TextStyle,
  box: { width: number; height: number },
  measure: Measure,
  options: { whole?: boolean } = {},
): FittedText {
  const value = displayText(text, style);
  const at = (size: number): string[] => wrapText(value, box.width, fontOf(style, size), measure);
  const max = style.size;
  const min = Math.min(style.minSize, max);
  let lines = at(max);
  if (fits(lines, max, style, box.height)) return { size: max, lines };
  // Binary search for the largest size that fits.
  let lo = min;
  let hi = max;
  let best: FittedText | null = null;
  for (let i = 0; i < SIZE_STEPS; i += 1) {
    const mid = (lo + hi) / 2;
    lines = at(mid);
    if (fits(lines, mid, style, box.height)) {
      best = { size: mid, lines };
      lo = mid;
    } else {
      hi = mid;
    }
  }
  if (best) return { size: Math.floor(best.size * 100) / 100, lines: best.lines };
  if (options.whole) return fitWhole(value, style, box, measure);
  // Even the smallest size overflows: keep maxLines lines (or what the height holds), cut the last.
  lines = at(min);
  const room = Math.max(
    1,
    Math.min(style.maxLines, Math.floor(box.height / (min * style.lineHeight) + 1e-6)),
  );
  if (lines.length > room) {
    const kept = lines.slice(0, room);
    const last = kept.pop() ?? '';
    kept.push(ellipsize(last, box.width, fontOf(style, min), measure));
    lines = kept;
  }
  return { size: min, lines };
}

/**
 * Every word of `value`, in any number of lines, at the largest size up to style.minSize whose
 * lines fit the box's height. Should not even a hundredth of the minimum fit (an empty box), the
 * lines overflow the box rather than lose words.
 */
function fitWhole(
  value: string,
  style: TextStyle,
  box: { width: number; height: number },
  measure: Measure,
): FittedText {
  const at = (size: number): string[] => wrapText(value, box.width, fontOf(style, size), measure);
  const fitsHeight = (lines: string[], size: number): boolean =>
    lines.length * size * style.lineHeight <= box.height * 1.001;
  const min = Math.min(style.minSize, style.size);
  let lo = min / 100;
  let hi = min;
  let best: FittedText | null = null;
  for (let i = 0; i < SIZE_STEPS; i += 1) {
    const mid = (lo + hi) / 2;
    const lines = at(mid);
    if (fitsHeight(lines, mid)) {
      best = { size: mid, lines };
      lo = mid;
    } else {
      hi = mid;
    }
  }
  if (best) return { size: Math.floor(best.size * 1000) / 1000, lines: best.lines };
  return { size: lo, lines: at(lo) };
}

// --- Legend -----------------------------------------------------------------------------------

export interface PlacedLegendEntry {
  routeId: string;
  /** The entry's whole box. */
  rect: Rect;
  /** The swatch: a short line, a dot or a badge, in the route's color. */
  swatch: { shape: 'line' | 'dot' | 'badge'; rect: Rect; color: string };
  /** Text inside a badge (the line's name), or null. */
  badgeText: { value: string; x: number; y: number; size: number; color: string } | null;
  /** Text after the swatch, or null. `y` is the text's vertical middle. */
  text: { value: string; x: number; y: number; size: number } | null;
}

export interface FittedLegend {
  size: number;
  entries: PlacedLegendEntry[];
  /** "+3 more" when not every route fits, placed after the last entry. */
  more: { value: string; x: number; y: number; size: number } | null;
}

const BADGE_MAX_CHARS = 4;

/** One entry's parts at text size `s`, relative to its own top-left. */
function legendEntryShape(
  entry: LegendEntry,
  swatch: 'line' | 'dot' | 'badge',
  s: number,
  style: TextStyle,
  measure: Measure,
): {
  width: number;
  height: number;
  place: (x: number, y: number, rowHeight: number) => PlacedLegendEntry;
} {
  const font = fontOf(style, s);
  const gap = s * 0.45;
  const useBadge = swatch === 'badge' && graphemes(entry.label).length <= BADGE_MAX_CHARS;
  const label = useBadge ? entry.detail : [entry.label, entry.detail].filter(Boolean).join('  ');
  const textWidth = label ? measure(label, font) : 0;
  let swatchW: number;
  let swatchH: number;
  let badgeSize = 0;
  if (useBadge) {
    badgeSize = s * 0.86;
    swatchW = Math.max(s * 1.9, measure(entry.label, fontOf(style, badgeSize)) + s * 0.8);
    swatchH = s * 1.4;
  } else if (swatch === 'dot') {
    swatchW = s * 0.72;
    swatchH = s * 0.72;
  } else {
    swatchW = s * 1.8;
    swatchH = s * 0.36;
  }
  const height = useBadge ? swatchH : s * 1.25;
  const width = swatchW + (label ? gap + textWidth : 0);
  return {
    width,
    height,
    place: (x, y, rowHeight) => {
      const mid = y + rowHeight / 2;
      const swatchRect: Rect = { x, y: mid - swatchH / 2, width: swatchW, height: swatchH };
      return {
        routeId: entry.routeId,
        rect: { x, y, width, height: rowHeight },
        swatch: {
          shape: useBadge ? 'badge' : swatch === 'dot' ? 'dot' : 'line',
          rect: swatchRect,
          color: entry.color,
        },
        badgeText: useBadge
          ? {
              value: entry.label,
              x: x + swatchW / 2,
              y: mid,
              size: badgeSize,
              color: entry.onColor,
            }
          : null,
        text: label ? { value: label, x: x + swatchW + gap, y: mid, size: s } : null,
      };
    },
  };
}

/** Lays out legend entries in rows inside `rect`, shrinking the text to fit (see the top). */
export function fitLegend(
  entries: readonly LegendEntry[],
  rect: Rect,
  swatch: 'line' | 'dot' | 'badge',
  align: 'left' | 'center',
  style: TextStyle,
  measure: Measure,
): FittedLegend {
  const attempt = (s: number, count: number, force: boolean): FittedLegend | null => {
    const colGap = s * 1.15;
    const rowGap = s * 0.5;
    const shapes = entries
      .slice(0, count)
      .map((e) => legendEntryShape(e, swatch, s, style, measure));
    const rowHeight = Math.max(s * 1.25, ...shapes.map((sh) => sh.height));
    const hidden = entries.length - count;
    const moreLabel = hidden > 0 ? `+${hidden} more` : null;
    const moreWidth = moreLabel ? measure(moreLabel, fontOf(style, s)) : 0;
    const rows: { shapes: typeof shapes; width: number }[] = [];
    let row: { shapes: typeof shapes; width: number } = { shapes: [], width: 0 };
    for (const shape of shapes) {
      const add = (row.shapes.length > 0 ? colGap : 0) + shape.width;
      if (row.shapes.length > 0 && row.width + add > rect.width) {
        rows.push(row);
        row = { shapes: [], width: 0 };
      }
      row.width += (row.shapes.length > 0 ? colGap : 0) + shape.width;
      row.shapes.push(shape);
    }
    if (row.shapes.length > 0) rows.push(row);
    const lastRow = rows.at(-1);
    if (moreLabel && lastRow) {
      if (lastRow.width + colGap + moreWidth > rect.width)
        rows.push({ shapes: [], width: moreWidth });
      else lastRow.width += colGap + moreWidth;
    }
    const totalHeight = rows.length * rowHeight + Math.max(0, rows.length - 1) * rowGap;
    if (!force && totalHeight > rect.height * 1.001) return null;
    const placed: PlacedLegendEntry[] = [];
    let more: FittedLegend['more'] = null;
    rows.forEach((r, i) => {
      let x = rect.x + (align === 'center' ? (rect.width - r.width) / 2 : 0);
      const y = rect.y + i * (rowHeight + rowGap);
      for (const shape of r.shapes) {
        placed.push(shape.place(x, y, rowHeight));
        x += shape.width + colGap;
      }
      if (moreLabel && i === rows.length - 1) {
        more = { value: moreLabel, x, y: y + rowHeight / 2, size: s };
      }
    });
    return { size: s, entries: placed, more };
  };

  const max = style.size;
  const min = Math.min(style.minSize, max);
  const first = attempt(max, entries.length, false);
  if (first) return first;
  let lo = min;
  let hi = max;
  let best: FittedLegend | null = null;
  for (let i = 0; i < 12; i += 1) {
    const mid = (lo + hi) / 2;
    const result = attempt(mid, entries.length, false);
    if (result) {
      best = result;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  if (best) return best;
  // Not every route fits even small: show as many as fit, then "+N more".
  for (let count = entries.length - 1; count >= 1; count -= 1) {
    const result = attempt(min, count, false);
    if (result) return result;
  }
  return attempt(min, Math.min(1, entries.length), true) ?? { size: min, entries: [], more: null };
}

// --- The whole frame ---------------------------------------------------------------------------

export type FittedItem =
  | (Extract<FrameItem, { kind: 'rect' }> & { fitted?: undefined })
  | (Extract<FrameItem, { kind: 'text' }> & { fitted: FittedText })
  | (Extract<FrameItem, { kind: 'badge' }> & { fitted: FittedText })
  | (Extract<FrameItem, { kind: 'legend' }> & { fitted: FittedLegend });

export interface FittedFrame extends Omit<PosterFrame, 'under' | 'over'> {
  under: FittedItem[];
  over: FittedItem[];
}

/** Badges keep a margin inside their shape. */
export function badgeTextBox(rect: Rect): { width: number; height: number } {
  return { width: rect.width * 0.84, height: rect.height * 0.8 };
}

function fitItem(item: FrameItem, measure: Measure): FittedItem {
  if (item.kind === 'rect') return item;
  if (item.kind === 'text') {
    // The credits are never cut: a license may need every word (see fitText).
    const whole = item.id === 'attribution';
    return { ...item, fitted: fitText(item.text, item.style, item.rect, measure, { whole }) };
  }
  if (item.kind === 'badge') {
    return { ...item, fitted: fitText(item.text, item.style, badgeTextBox(item.rect), measure) };
  }
  return {
    ...item,
    fitted: fitLegend(item.entries, item.rect, item.swatch, item.align, item.style, measure),
  };
}

/** Fits every text and legend of a computed frame. */
export function fitFrame(frame: PosterFrame, measure: Measure): FittedFrame {
  return {
    ...frame,
    under: frame.under.map((item) => fitItem(item, measure)),
    over: frame.over.map((item) => fitItem(item, measure)),
  };
}

/** Where line `index` of a fitted text block sits: the top of its line box. */
export function lineTop(
  rect: Rect,
  fitted: FittedText,
  style: Pick<TextStyle, 'lineHeight' | 'valign'>,
  index: number,
): number {
  const lineBox = fitted.size * style.lineHeight;
  const block = fitted.lines.length * lineBox;
  const top =
    style.valign === 'top'
      ? rect.y
      : style.valign === 'bottom'
        ? rect.y + rect.height - block
        : rect.y + (rect.height - block) / 2;
  return top + index * lineBox;
}
