// Paints the poster's frame (src/poster/fit-frame.ts FittedFrame) and its stickers on a Canvas 2D
// context: a direct transcription of src/poster/Frame.tsx and Stickers.tsx, so the print shows what
// the screen shows. Every position comes from the fitted frame, in poster units, scaled by
// `scale` (output px per unit) and shifted up by the band's first row (`offsetY`): the export
// paints one horizontal band of the poster at a time, and the canvas clips the rest.
//
// Text sits in its CSS line box like the DOM's: the baseline is at
//   lineTop + (lineHeight − (ascent + descent)) / 2 + ascent
// with the font's own ascent and descent (measureText's fontBoundingBox*), as CSS centers glyphs.

import {
  displayText,
  lineTop,
  type FittedItem,
  type FittedText,
  type Measure,
} from '@/poster/fit-frame';
import type { FittedFrame } from '@/poster/fit-frame';
import type { Rect, TextStyle } from '@/poster/layout-spec';
import type { TextRun } from './pdf';

/** The parts of CanvasRenderingContext2D the painter uses (tests pass a recorder). */
export type PaintContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'setTransform'
  | 'translate'
  | 'rotate'
  | 'scale'
  | 'beginPath'
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'fill'
  | 'clip'
  | 'fillRect'
  | 'fillText'
  | 'measureText'
  | 'drawImage'
  | 'font'
  | 'fillStyle'
  | 'globalAlpha'
  | 'textAlign'
  | 'textBaseline'
  | 'direction'
  | 'letterSpacing'
  | 'fontKerning'
  | 'imageSmoothingEnabled'
  | 'imageSmoothingQuality'
>;

export interface PaintOptions {
  /** Output pixels per poster unit. */
  scale: number;
  /** The output row at the canvas's top edge (the band's first row). */
  offsetY: number;
}

/** A CSS-like rounded corner: one radius, or separate x and y radii (percent corners). */
type Radius = number | { x: number; y: number };

function shape(ctx: PaintContext, r: Rect, radius: Radius, o: PaintOptions): void {
  const x = r.x * o.scale;
  const y = r.y * o.scale - o.offsetY;
  const w = r.width * o.scale;
  const h = r.height * o.scale;
  const rx = (typeof radius === 'number' ? radius : radius.x) * o.scale;
  const ry = (typeof radius === 'number' ? radius : radius.y) * o.scale;
  if (rx <= 0 || ry <= 0) {
    ctx.rect(x, y, w, h);
  } else if (rx * 2 >= w - 1e-6 && ry * 2 >= h - 1e-6) {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else {
    const corner = { x: Math.min(rx, w / 2), y: Math.min(ry, h / 2) };
    ctx.roundRect(x, y, w, h, [corner]);
  }
}

function fontString(family: string, weight: number, sizePx: number): string {
  return `${weight} ${sizePx}px ${family}`;
}

/** Sets the font for text of `size` poster units; returns its ascent and descent in px. */
function setFont(
  ctx: PaintContext,
  style: Pick<TextStyle, 'family' | 'weight' | 'tracking'>,
  size: number,
  o: PaintOptions,
): { ascent: number; descent: number } {
  const px = size * o.scale;
  ctx.font = fontString(style.family, style.weight, px);
  ctx.letterSpacing = style.tracking ? `${style.tracking * px}px` : '0px';
  ctx.fontKerning = 'normal';
  // Canvas text, like the DOM, runs the browser's bidi algorithm: Hebrew and Arabic come out in
  // reading order by themselves, so frame text is never reordered (unlike deck.gl's labels,
  // src/text/bidi.ts). The base direction is the DOM frame's (the page is left to right), so a
  // mixed line orders the same on screen and in print.
  ctx.direction = 'ltr';
  const m = ctx.measureText('Hg');
  // Older engines lack fontBoundingBox*: fall back to typical Latin metrics.
  const ascent = Number.isFinite(m.fontBoundingBoxAscent) ? m.fontBoundingBoxAscent : px * 0.9;
  const descent = Number.isFinite(m.fontBoundingBoxDescent) ? m.fontBoundingBoxDescent : px * 0.22;
  return { ascent, descent };
}

/** Draws one line of text in a CSS line box (top and height in poster units). */
function lineText(
  ctx: PaintContext,
  text: string,
  box: { x: number; width: number; top: number; height: number },
  align: CanvasTextAlign,
  metrics: { ascent: number; descent: number },
  o: PaintOptions,
): void {
  const lineH = box.height * o.scale;
  const baseline =
    box.top * o.scale -
    o.offsetY +
    (lineH - (metrics.ascent + metrics.descent)) / 2 +
    metrics.ascent;
  const x =
    align === 'center'
      ? (box.x + box.width / 2) * o.scale
      : align === 'right'
        ? (box.x + box.width) * o.scale
        : box.x * o.scale;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, baseline);
}

function textLines(
  ctx: PaintContext,
  rect: Rect,
  fitted: FittedText,
  style: TextStyle,
  o: PaintOptions,
): void {
  if (fitted.lines.length === 0) return;
  ctx.save();
  ctx.globalAlpha = style.opacity;
  ctx.fillStyle = style.color;
  const metrics = setFont(ctx, style, fitted.size, o);
  const lineBox = fitted.size * style.lineHeight;
  fitted.lines.forEach((line, i) => {
    lineText(
      ctx,
      line,
      { x: rect.x, width: rect.width, top: lineTop(rect, fitted, style, i), height: lineBox },
      style.align,
      metrics,
      o,
    );
  });
  ctx.restore();
}

function paintRect(
  ctx: PaintContext,
  item: Extract<FittedItem, { kind: 'rect' }>,
  o: PaintOptions,
) {
  ctx.save();
  ctx.globalAlpha = item.opacity;
  if (item.fill) {
    ctx.fillStyle = item.fill;
    ctx.beginPath();
    shape(ctx, item.rect, item.radius, o);
    ctx.fill();
  }
  const sw = item.strokeWidth;
  if (item.stroke && sw > 0) {
    // A CSS border: the ring between the box and the box inset by the stroke width.
    const r = item.rect;
    const inner: Rect = {
      x: r.x + sw,
      y: r.y + sw,
      width: Math.max(0, r.width - 2 * sw),
      height: Math.max(0, r.height - 2 * sw),
    };
    ctx.fillStyle = item.stroke;
    ctx.beginPath();
    shape(ctx, r, item.radius, o);
    if (inner.width > 0 && inner.height > 0) shape(ctx, inner, Math.max(0, item.radius - sw), o);
    ctx.fill('evenodd');
  }
  ctx.restore();
}

function paintBadge(
  ctx: PaintContext,
  item: Extract<FittedItem, { kind: 'badge' }>,
  o: PaintOptions,
) {
  const r = item.rect;
  const radius: Radius =
    item.shape === 'circle'
      ? { x: r.width / 2, y: r.height / 2 }
      : item.shape === 'rounded'
        ? { x: r.width * 0.14, y: r.height * 0.14 }
        : 0;
  ctx.save();
  ctx.fillStyle = item.fill;
  ctx.beginPath();
  shape(ctx, r, radius, o);
  ctx.fill();
  ctx.restore();
  const inner: Rect = {
    x: r.x + r.width * 0.08,
    y: r.y + r.height * 0.1,
    width: r.width * 0.84,
    height: r.height * 0.8,
  };
  textLines(ctx, inner, item.fitted, item.style, o);
}

function paintLegend(
  ctx: PaintContext,
  item: Extract<FittedItem, { kind: 'legend' }>,
  o: PaintOptions,
) {
  const { fitted, style } = item;
  for (const entry of fitted.entries) {
    const sw = entry.swatch;
    const radius: Radius =
      sw.shape === 'dot'
        ? { x: sw.rect.width / 2, y: sw.rect.height / 2 }
        : sw.shape === 'line'
          ? sw.rect.height / 2
          : sw.rect.height * 0.18;
    ctx.save();
    ctx.fillStyle = sw.color;
    ctx.beginPath();
    shape(ctx, sw.rect, radius, o);
    ctx.fill();
    ctx.restore();
    if (entry.badgeText) {
      ctx.save();
      ctx.fillStyle = entry.badgeText.color;
      const badgeStyle = { family: style.family, weight: Math.max(style.weight, 700), tracking: 0 };
      const metrics = setFont(ctx, badgeStyle, entry.badgeText.size, o);
      lineText(
        ctx,
        entry.badgeText.value,
        { x: sw.rect.x, width: sw.rect.width, top: sw.rect.y, height: sw.rect.height },
        'center',
        metrics,
        o,
      );
      ctx.restore();
    }
    if (entry.text) {
      ctx.save();
      ctx.globalAlpha = style.opacity;
      ctx.fillStyle = style.color;
      const t = entry.text;
      const metrics = setFont(ctx, style, t.size, o);
      lineText(
        ctx,
        displayText(t.value, style),
        { x: t.x, width: 0, top: t.y - t.size * 0.75, height: t.size * 1.5 },
        'left',
        metrics,
        o,
      );
      ctx.restore();
    }
  }
  if (fitted.more) {
    const m = fitted.more;
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = style.color;
    const metrics = setFont(ctx, style, m.size, o);
    lineText(
      ctx,
      m.value,
      { x: m.x, width: 0, top: m.y - m.size * 0.75, height: m.size * 1.5 },
      'left',
      metrics,
      o,
    );
    ctx.restore();
  }
}

/** Paints frame items in order (rects, text, the badge, the legend). */
export function paintItems(ctx: PaintContext, items: readonly FittedItem[], o: PaintOptions): void {
  for (const item of items) {
    if (item.kind === 'rect') paintRect(ctx, item, o);
    else if (item.kind === 'text') {
      // Stand-in text for empty fields is screen-only; computeFrame never adds it for export.
      if (!item.placeholder) textLines(ctx, item.rect, item.fitted, item.style, o);
    } else if (item.kind === 'badge') paintBadge(ctx, item, o);
    else paintLegend(ctx, item, o);
  }
}

/** Fills the band with the paper color. */
export function paintPaper(
  ctx: PaintContext,
  frame: Pick<FittedFrame, 'background'>,
  size: { width: number; height: number },
): void {
  ctx.save();
  ctx.fillStyle = frame.background;
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.restore();
}

/** Paints the print shop's crop marks (plan.ts cropMarks) in black, `offsetY` rows up. */
export function paintCropMarks(
  ctx: PaintContext,
  marks: readonly { x: number; y: number; width: number; height: number }[],
  offsetY: number,
): void {
  if (marks.length === 0) return;
  ctx.save();
  ctx.fillStyle = '#000000';
  for (const m of marks) ctx.fillRect(m.x, m.y - offsetY, m.width, m.height);
  ctx.restore();
}

// --- Stickers ---------------------------------------------------------------------------------

/** A sticker ready to draw: its image and where it goes (fractions of the poster, as stored). */
export interface StickerPaint {
  image: CanvasImageSource;
  /** Height / width of the image. */
  aspect: number;
  x: number;
  y: number;
  /** Width as a fraction of the poster's width. */
  size: number;
  /** Degrees clockwise. */
  rotation: number;
  /** Mirrored left to right in its own frame, before the rotation (as the screen's CSS). */
  flipX: boolean;
}

/**
 * Paints stickers centered at (x·W, y·H), `size·W` wide, rotated about their center and, when
 * flipped, mirrored first: the screen's `rotate(r)` with a `scaleX(-1)` image inside.
 */
export function paintStickers(
  ctx: PaintContext,
  stickers: readonly StickerPaint[],
  poster: { width: number; height: number },
  offsetY: number,
): void {
  for (const s of stickers) {
    const w = s.size * poster.width;
    const h = w * s.aspect;
    ctx.save();
    ctx.translate(s.x * poster.width, s.y * poster.height - offsetY);
    ctx.rotate((s.rotation * Math.PI) / 180);
    if (s.flipX) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(s.image, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

// --- Text for the PDF's selectable layer --------------------------------------------------------

/**
 * Every line of the frame's text blocks (title, subtitle, facts, credits, footer) with its left
 * edge and baseline in poster units, for the PDF's invisible text layer. The baseline is
 * approximate (the middle of the line box plus a third of the size): it only guides selection.
 */
export function frameTextRuns(
  frame: Pick<FittedFrame, 'under' | 'over'>,
  measure: Measure,
): TextRun[] {
  const runs: TextRun[] = [];
  for (const item of [...frame.under, ...frame.over]) {
    if (item.kind !== 'text' || item.placeholder) continue;
    const { style, fitted, rect } = item;
    const lineBox = fitted.size * style.lineHeight;
    fitted.lines.forEach((line, i) => {
      const width = measure(line, {
        family: style.family,
        weight: style.weight,
        size: fitted.size,
        tracking: style.tracking,
      });
      const x =
        style.align === 'center'
          ? rect.x + (rect.width - width) / 2
          : style.align === 'right'
            ? rect.x + rect.width - width
            : rect.x;
      const top = lineTop(rect, fitted, style, i);
      runs.push({
        text: line,
        x,
        baseline: top + lineBox / 2 + fitted.size * 0.33,
        size: fitted.size,
        width,
      });
    });
  }
  return runs;
}
