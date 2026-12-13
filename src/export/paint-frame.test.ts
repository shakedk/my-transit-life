import { describe, expect, it } from 'vitest';
import { basemapAttribution, basemapBackground } from '@/map/basemaps';
import { computeFrame } from '@/poster/compute-frame';
import { fitFrame, graphemes, lineTop, type FontSpec } from '@/poster/fit-frame';
import { RENDER_LAYOUT_IDS } from '@/poster/layouts';
import { tinyPoster } from '@/poster/test-poster';
import { frameTextRuns, paintItems, paintStickers, type PaintContext } from './paint-frame';

/** A monospace measure, like fit-frame's tests: every character is 0.6 em. */
const measure = (text: string, font: FontSpec): number =>
  graphemes(text).length * font.size * (0.6 + font.tracking);

interface Call {
  op: string;
  args: unknown[];
  state: { font: string; fillStyle: string; globalAlpha: number; textAlign: string };
}

/** Records what the painter asks a canvas to do (a stand-in for CanvasRenderingContext2D). */
function recorder(): { ctx: PaintContext; calls: Call[] } {
  const calls: Call[] = [];
  const state = { font: '', fillStyle: '#000000', globalAlpha: 1, textAlign: 'start' };
  const stack: (typeof state)[] = [];
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      calls.push({ op, args, state: { ...state } });
    };
  const ctx = {
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop()),
    setTransform: record('setTransform'),
    translate: record('translate'),
    rotate: record('rotate'),
    scale: record('scale'),
    beginPath: record('beginPath'),
    rect: record('rect'),
    roundRect: record('roundRect'),
    ellipse: record('ellipse'),
    fill: record('fill'),
    clip: record('clip'),
    fillRect: record('fillRect'),
    fillText: record('fillText'),
    drawImage: record('drawImage'),
    measureText: () => ({ fontBoundingBoxAscent: 9, fontBoundingBoxDescent: 3 }),
    get font() {
      return state.font;
    },
    set font(v: string) {
      state.font = v;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v: string) {
      state.fillStyle = v;
    },
    get globalAlpha() {
      return state.globalAlpha;
    },
    set globalAlpha(v: number) {
      state.globalAlpha = v;
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(v: string) {
      state.textAlign = v;
    },
    textBaseline: 'alphabetic',
    letterSpacing: '0px',
    fontKerning: 'auto',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a recorder with only what paint-frame.ts uses
  return { ctx: ctx as unknown as PaintContext, calls };
}

function framed(layoutId: string, basemap = tinyPoster().basemap) {
  const poster = { ...tinyPoster(), basemap };
  const frame = computeFrame(poster, {
    mapBackground: basemapBackground(poster.basemap, poster.palette.paper),
    mapAttribution: basemapAttribution(poster.basemap),
    layoutId,
    placeholders: false,
  });
  return fitFrame(frame, measure);
}

const painted = (calls: Call[]): string =>
  calls
    .filter((c) => c.op === 'fillText')
    .map((c) => String(c.args[0]))
    .join(' ');

describe('the frame painter', () => {
  it.each(RENDER_LAYOUT_IDS)('paints the title and both credits in the %s layout', (layout) => {
    const streets = { kind: 'openfreemap', style: 'positron', fallbackColor: '#e9e5dc' } as const;
    const fitted = framed(layout, streets);
    const { ctx, calls } = recorder();
    paintItems(ctx, [...fitted.under, ...fitted.over], { scale: 2, offsetY: 0 });
    const text = painted(calls).replaceAll(/\s+/g, ' ');
    expect(text.toLowerCase()).toContain('tiny lines');
    expect(text).toContain('Data: test feed');
    expect(text).toContain('OpenFreeMap');
    expect(text).toContain('OpenStreetMap');
    expect(text).toContain('transitlife.co');
  });

  it('scales poster units and shifts by the band’s first row', () => {
    const fitted = framed('classic');
    const title = fitted.under.find((i) => i.kind === 'text' && i.id === 'title');
    if (!title || title.kind !== 'text') throw new Error('no title');
    const one = recorder();
    paintItems(one.ctx, [title], { scale: 1, offsetY: 0 });
    const shifted = recorder();
    paintItems(shifted.ctx, [title], { scale: 3, offsetY: 100 });
    const a = one.calls.find((c) => c.op === 'fillText');
    const b = shifted.calls.find((c) => c.op === 'fillText');
    if (!a || !b) throw new Error('no text painted');
    expect(b.args[1]).toBeCloseTo(Number(a.args[1]) * 3, 6);
    // The baseline sits in the CSS line box: top + (L − (ascent + descent)) / 2 + ascent, with
    // the recorder's font metrics (ascent 9, descent 3) in output px.
    const lineBox = title.fitted.size * title.style.lineHeight;
    const top = lineTop(title.rect, title.fitted, title.style, 0);
    expect(a.args[2]).toBeCloseTo(top + (lineBox - 12) / 2 + 9, 6);
    expect(b.args[2]).toBeCloseTo(top * 3 - 100 + (lineBox * 3 - 12) / 2 + 9, 6);
    expect(a.state.font).toContain(`${title.fitted.size}px`);
    expect(b.state.font).toContain(`${title.fitted.size * 3}px`);
  });

  it('draws a CSS-style border as a ring inside the box', () => {
    const { ctx, calls } = recorder();
    paintItems(
      ctx,
      [
        {
          kind: 'rect',
          id: 'r',
          rect: { x: 10, y: 20, width: 100, height: 50 },
          fill: '#ffffff',
          stroke: '#ff0000',
          strokeWidth: 4,
          radius: 0,
          opacity: 0.5,
        },
      ],
      { scale: 2, offsetY: 10 },
    );
    const rects = calls.filter((c) => c.op === 'rect').map((c) => c.args);
    expect(rects).toEqual([
      [20, 30, 200, 100], // the fill
      [20, 30, 200, 100], // the ring's outer edge
      [28, 38, 184, 84], // the ring's inner edge, inset by the stroke
    ]);
    const fills = calls.filter((c) => c.op === 'fill');
    expect(fills.map((c) => c.args)).toEqual([[], ['evenodd']]);
    expect(fills.map((c) => c.state.fillStyle)).toEqual(['#ffffff', '#ff0000']);
    expect(fills.every((c) => c.state.globalAlpha === 0.5)).toBe(true);
  });

  it('places stickers by their center, size and rotation', () => {
    const { ctx, calls } = recorder();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the recorder never reads it
    const image = {} as CanvasImageSource;
    paintStickers(
      ctx,
      [{ image, aspect: 0.5, x: 0.25, y: 0.5, size: 0.2, rotation: 90, flipX: false }],
      { width: 1000, height: 1400 },
      200,
    );
    expect(calls.find((c) => c.op === 'translate')?.args).toEqual([250, 500]);
    expect(calls.find((c) => c.op === 'rotate')?.args[0]).toBeCloseTo(Math.PI / 2, 9);
    expect(calls.some((c) => c.op === 'scale')).toBe(false);
    expect(calls.find((c) => c.op === 'drawImage')?.args).toEqual([image, -100, -50, 200, 100]);
  });

  it('mirrors a flipped sticker in its own frame: after the rotation, before the image', () => {
    const { ctx, calls } = recorder();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the recorder never reads it
    const image = {} as CanvasImageSource;
    paintStickers(
      ctx,
      [{ image, aspect: 1, x: 0.5, y: 0.5, size: 0.1, rotation: 30, flipX: true }],
      { width: 1000, height: 1400 },
      0,
    );
    const ops = calls.map((c) => c.op).filter((op) => op !== 'save' && op !== 'restore');
    expect(ops.slice(0, 4)).toEqual(['translate', 'rotate', 'scale', 'drawImage']);
    expect(calls.find((c) => c.op === 'scale')?.args).toEqual([-1, 1]);
  });
});

describe('text runs for the PDF', () => {
  it('lists every text line with its left edge and baseline inside its box', () => {
    const fitted = framed('classic');
    const runs = frameTextRuns(fitted, measure);
    expect(
      runs
        .map((r) => r.text)
        .join(' ')
        .toLowerCase(),
    ).toContain('tiny lines');
    for (const item of [...fitted.under, ...fitted.over]) {
      if (item.kind !== 'text') continue;
      for (const line of item.fitted.lines) {
        const run = runs.find((r) => r.text === line);
        if (!run) throw new Error(`no run for ${line}`);
        expect(run.x).toBeGreaterThanOrEqual(item.rect.x - 1e-6);
        expect(run.x + run.width).toBeLessThanOrEqual(item.rect.x + item.rect.width + 1e-6);
        expect(run.size).toBe(item.fitted.size);
      }
    }
  });
});
