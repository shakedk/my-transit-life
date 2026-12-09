import { describe, expect, it } from 'vitest';
import { PAPER_SIZES, ORIENTATIONS } from '@/domain/paper';
import {
  cropMarks,
  defaultDpi,
  DESKTOP_LIMITS,
  maxDpi,
  MOBILE_LIMITS,
  outputSize,
  pagePoints,
  pixelRatioFor,
  planExport,
  printMargins,
  PRINT_SHOP,
  resolveDpi,
  type DeviceLimits,
  type ExportPlan,
  type PixelRect,
} from './plan';

const MAP = { x: 40, y: 40, width: 920, height: 1000 };

function plan(overrides: Partial<Parameters<typeof planExport>[0]> = {}): ExportPlan {
  const size = outputSize('A4', 'portrait', 150);
  return planExport({
    ...size,
    dpi: 150,
    mapRect: MAP,
    tiledBasemap: false,
    limits: DESKTOP_LIMITS,
    ...overrides,
  });
}

/** Counts how many copy rects cover each pixel of `area` (sampled on a grid of every pixel). */
/**
 * How tiles copy pixels: `size` is the number of pixels covered at least once, and `most` the
 * highest number of tiles copying one pixel (1 = no pixel is drawn twice). Counted in a typed
 * array over the tiles' bounding box and checked once, because a string-keyed map and one
 * `expect` per pixel (millions at A4) took over 10 s on CI.
 */
function coverage(p: ExportPlan): { size: number; most: number } {
  const rects = p.bands.flatMap((band) => band.tiles.map((tile) => tile.copy));
  if (rects.length === 0) return { size: 0, most: 0 };
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const width = Math.max(...rects.map((r) => r.x + r.width)) - x0;
  const height = Math.max(...rects.map((r) => r.y + r.height)) - y0;
  const counts = new Uint8Array(width * height);
  for (const r of rects) {
    for (let y = r.y - y0; y < r.y - y0 + r.height; y += 1) {
      for (let x = r.x - x0; x < r.x - x0 + r.width; x += 1) {
        const i = y * width + x;
        counts[i] = (counts[i] ?? 0) + 1;
      }
    }
  }
  let size = 0;
  let most = 0;
  for (const n of counts) {
    if (n > 0) size += 1;
    if (n > most) most = n;
  }
  return { size, most };
}

const contains = (outer: PixelRect, inner: PixelRect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

describe('output size and page size', () => {
  it('matches ISO paper at common DPIs', () => {
    expect(outputSize('A4', 'portrait', 300)).toEqual({ width: 2480, height: 3508 });
    expect(outputSize('A4', 'portrait', 150)).toEqual({ width: 1240, height: 1754 });
    expect(outputSize('A2', 'portrait', 300)).toEqual({ width: 4961, height: 7016 });
    expect(outputSize('A0', 'portrait', 300)).toEqual({ width: 9933, height: 14043 });
    expect(outputSize('A3', 'landscape', 200)).toEqual({ width: 3307, height: 2339 });
  });

  it('gives PDF pages in points (1/72 inch)', () => {
    const a4 = pagePoints('A4', 'portrait');
    expect(a4.width).toBeCloseTo(595.276, 2);
    expect(a4.height).toBeCloseTo(841.89, 2);
    const a0 = pagePoints('A0', 'landscape');
    expect(a0.width).toBeCloseTo(3370.394, 2);
    expect(a0.height).toBeCloseTo(2383.937, 2);
  });
});

describe('DPI defaults and limits', () => {
  it('defaults to 300 up to A2, 300/200 for A1 and 200/150 for A0', () => {
    for (const paper of ['A4', 'A3', 'A2'] as const) {
      expect(defaultDpi(paper, false)).toBe(300);
      expect(defaultDpi(paper, true)).toBe(300);
    }
    expect(defaultDpi('A1', false)).toBe(300);
    expect(defaultDpi('A1', true)).toBe(200);
    expect(defaultDpi('A0', false)).toBe(200);
    expect(defaultDpi('A0', true)).toBe(150);
  });

  it('lets a desktop export every paper at its default and A0 at 300 dpi', () => {
    for (const paper of PAPER_SIZES) {
      for (const orientation of ORIENTATIONS) {
        const r = resolveDpi(paper, orientation, defaultDpi(paper, false), DESKTOP_LIMITS);
        expect(r.limited).toBe(false);
      }
    }
    expect(resolveDpi('A0', 'portrait', 300, DESKTOP_LIMITS)).toMatchObject({
      dpi: 300,
      limited: false,
      width: 9933,
      height: 14043,
    });
  });

  it('lowers the DPI to fit a phone and says so', () => {
    const r = resolveDpi('A0', 'portrait', 300, MOBILE_LIMITS);
    expect(r.limited).toBe(true);
    expect(r.requested).toBe(300);
    expect(r.width).toBeLessThanOrEqual(MOBILE_LIMITS.maxCanvasSide);
    expect(r.width * r.height).toBeLessThanOrEqual(MOBILE_LIMITS.maxPixels);
    // The next DPI up would not fit.
    const next = outputSize('A0', 'portrait', r.dpi + 1);
    expect(
      next.width > MOBILE_LIMITS.maxCanvasSide ||
        next.width * next.height > MOBILE_LIMITS.maxPixels,
    ).toBe(true);
    // A4 at 300 fits a phone.
    expect(resolveDpi('A4', 'portrait', 300, MOBILE_LIMITS).limited).toBe(false);
  });

  it('respects the longest canvas side for landscape posters', () => {
    const narrow: DeviceLimits = { ...DESKTOP_LIMITS, maxCanvasSide: 8192 };
    const r = resolveDpi('A0', 'landscape', 300, narrow);
    expect(r.width).toBeLessThanOrEqual(8192);
    expect(r.limited).toBe(true);
    expect(maxDpi('A0', 'landscape', narrow)).toBe(r.dpi);
  });

  it('clamps nonsense requests', () => {
    expect(resolveDpi('A4', 'portrait', Number.NaN, DESKTOP_LIMITS).dpi).toBe(300);
    expect(resolveDpi('A4', 'portrait', -5, DESKTOP_LIMITS).dpi).toBe(36);
    expect(resolveDpi('A4', 'portrait', 10_000, DESKTOP_LIMITS).requested).toBe(600);
  });
});

describe('the tile plan', () => {
  it('rejects an empty poster', () => {
    expect(() => plan({ width: 0, height: 0 })).toThrow(RangeError);
  });

  it('uses a whole pixel ratio near 1,000 CSS px of poster width', () => {
    expect(pixelRatioFor(500)).toBe(1);
    expect(pixelRatioFor(1240)).toBe(1);
    expect(pixelRatioFor(2480)).toBe(2);
    expect(pixelRatioFor(9933)).toBe(10);
    const p = plan({ ...outputSize('A2', 'portrait', 300), dpi: 300 });
    expect(p.ratio).toBe(5);
    expect(p.cssWidth).toBeCloseTo(4961 / 5, 9);
  });

  it('puts the map on whole pixels', () => {
    const p = plan();
    for (const v of [p.map.x, p.map.y, p.map.width, p.map.height])
      expect(Number.isInteger(v)).toBe(true);
    expect(p.map.x).toBe(Math.round(40 * p.scale));
    expect(p.map.width).toBe(Math.round(960 * p.scale) - Math.round(40 * p.scale));
  });

  it('keeps tiles whole in CSS and device pixels', () => {
    for (const [paper, dpi] of [
      ['A4', 150],
      ['A4', 300],
      ['A2', 300],
      ['A0', 300],
    ] as const) {
      const size = outputSize(paper, 'portrait', dpi);
      const p = plan({ ...size, dpi });
      expect(p.tile.inner % p.ratio).toBe(0);
      expect(p.tile.overlap % p.ratio).toBe(0);
      expect(Number.isInteger(p.tile.cssSize)).toBe(true);
      expect(p.tile.size).toBeLessThanOrEqual(4096);
      expect(p.tile.size).toBe(p.tile.inner + 2 * p.tile.overlap);
    }
  });

  it('bands cover every row exactly once', () => {
    const p = plan({ tileSize: 256 });
    let y = 0;
    for (const band of p.bands) {
      expect(band.y).toBe(y);
      expect(band.height).toBeGreaterThan(0);
      y += band.height;
    }
    expect(y).toBe(p.height);
  });

  it('tiles cover the map exactly once, with no gaps and no overlap', () => {
    const p = plan({ ...outputSize('A4', 'portrait', 36), dpi: 36, tileSize: 64 });
    expect(p.tileCount).toBeGreaterThan(4);
    const counts = coverage(p);
    expect(counts.size).toBe(p.map.width * p.map.height);
    expect(counts.most).toBe(1);
    for (const band of p.bands) {
      for (const tile of band.tiles) {
        expect(contains(p.map, tile.copy)).toBe(true);
        expect(contains(tile.render, tile.copy)).toBe(true);
        expect(tile.copy.y).toBeGreaterThanOrEqual(band.y);
        expect(tile.copy.y + tile.copy.height).toBeLessThanOrEqual(band.y + band.height);
      }
    }
  });

  it('places each tile by its center relative to the map center', () => {
    const p = plan({ tileSize: 256 });
    const tile = p.bands.flatMap((b) => b.tiles)[0];
    if (!tile) throw new Error('no tile');
    const cx = tile.render.x + tile.render.width / 2;
    const cy = tile.render.y + tile.render.height / 2;
    expect(tile.offsetCss[0]).toBeCloseTo((cx - (p.map.x + p.map.width / 2)) / p.ratio, 9);
    expect(tile.offsetCss[1]).toBeCloseTo((cy - (p.map.y + p.map.height / 2)) / p.ratio, 9);
  });

  it('draws the whole map in one tile when it fits', () => {
    const p = plan({ ...outputSize('A4', 'portrait', 72), dpi: 72, tileSize: 4096 });
    expect(p.tileCount).toBe(1);
    expect(p.bands).toHaveLength(1);
  });

  it('a street background gets a wider overlap', () => {
    const plain = plan({ tileSize: 1024 });
    const tiled = plan({ tileSize: 1024, tiledBasemap: true });
    expect(tiled.tile.overlap).toBeGreaterThan(plain.tile.overlap);
    expect(tiled.tile.size).toBeLessThanOrEqual(1024);
  });

  it('keeps a band within the band budget and the GPU limit', () => {
    const size = outputSize('A0', 'landscape', 300);
    const p = plan({ ...size, dpi: 300 });
    expect(p.width * p.tile.inner).toBeLessThanOrEqual(DESKTOP_LIMITS.maxBandPixels);
    const small = plan({ ...size, dpi: 300, limits: { ...DESKTOP_LIMITS, maxGlSize: 2048 } });
    expect(small.tile.size).toBeLessThanOrEqual(2048);
  });

  it('copes with a map box that has no area', () => {
    const p = plan({ mapRect: { x: 0, y: 0, width: 0, height: 0 } });
    expect(p.tileCount).toBe(0);
    expect(p.bands.reduce((n, b) => n + b.height, 0)).toBe(p.height);
  });
});

const intersects = (a: PixelRect, b: PixelRect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** True when the line at `edge` runs through [from, from + size]. */
const on = (edge: number, from: number, size: number): boolean =>
  from <= edge && edge <= from + size;

describe('print shop: bleed and crop marks', () => {
  const FULL = { x: 0, y: 0, width: 1000, height: 1414.2857 };

  it('adds 3 mm of bleed and a 10 mm slug at the DPI, in whole pixels', () => {
    expect(printMargins(300)).toEqual({ bleed: 35, slug: 118 });
    expect(printMargins(150)).toEqual({ bleed: 18, slug: 59 });
    expect(PRINT_SHOP.slugMm).toBeGreaterThan(
      PRINT_SHOP.bleedMm + PRINT_SHOP.markGapMm + PRINT_SHOP.markLengthMm,
    );
  });

  it('makes the page the trim plus the slug on every side; the trim stays the paper', () => {
    const plain = resolveDpi('A4', 'portrait', 300, DESKTOP_LIMITS);
    expect(plain.page).toEqual({ width: 2480, height: 3508 });
    expect(plain.margins).toBeNull();
    const shop = resolveDpi('A4', 'portrait', 300, DESKTOP_LIMITS, true);
    expect([shop.width, shop.height]).toEqual([2480, 3508]);
    expect(shop.page).toEqual({ width: 2480 + 2 * 118, height: 3508 + 2 * 118 });
    expect(shop.margins).toEqual(printMargins(300));
    // A0 landscape: the slug counts toward the device's limits.
    for (const paper of PAPER_SIZES) {
      const s = resolveDpi(paper, 'landscape', 600, MOBILE_LIMITS, true);
      expect(s.page.width).toBeLessThanOrEqual(MOBILE_LIMITS.maxCanvasSide);
      expect(s.page.width * s.page.height).toBeLessThanOrEqual(MOBILE_LIMITS.maxPixels);
    }
  });

  it('puts the poster in the middle at the same scale, and keeps the map inside unless it meets the edge', () => {
    const size = outputSize('A4', 'portrait', 150);
    const margins = printMargins(150);
    const without = plan({ ...size, dpi: 150 });
    const shop = plan({ ...size, dpi: 150, margins });
    expect([shop.width, shop.height]).toEqual([size.width + 118, size.height + 118]);
    expect(shop.trim).toEqual({ x: 59, y: 59, ...size });
    expect(shop.bleed).toEqual({
      x: 41,
      y: 41,
      width: size.width + 36,
      height: size.height + 36,
    });
    // Lines, labels and the zoom do not change.
    expect([shop.scale, shop.ratio, shop.cssWidth]).toEqual([
      without.scale,
      without.ratio,
      without.cssWidth,
    ]);
    expect(shop.mapCss).toEqual(without.mapCss);
    // A map with a margin round it stays in its box.
    expect(shop.map).toEqual({ ...without.map, x: without.map.x + 59, y: without.map.y + 59 });
    expect(shop.mapTrim).toEqual(shop.map);
  });

  it('runs a map that meets the poster’s edge into the bleed, centered as before', () => {
    const size = outputSize('A4', 'portrait', 150);
    const shop = plan({
      ...size,
      dpi: 150,
      mapRect: FULL,
      margins: printMargins(150),
      tileSize: 256,
    });
    expect(shop.mapTrim).toEqual(shop.trim);
    expect(shop.map).toEqual(shop.bleed);
    // Tiles cover the whole bleed box exactly once.
    const counts = coverage(shop);
    expect(counts.size).toBe(shop.map.width * shop.map.height);
    expect(counts.most).toBe(1);
    // ...each placed relative to the poster's map box (the view's center), not the bleed's.
    for (const tile of shop.bands.flatMap((b) => b.tiles)) {
      const cx = tile.render.x + tile.render.width / 2;
      expect(tile.offsetCss[0]).toBeCloseTo(
        (cx - (shop.mapTrim.x + shop.mapTrim.width / 2)) / shop.ratio,
        9,
      );
    }
    // Only the sides that meet the edge: a map flush with the top only grows upward.
    const top = plan({
      ...size,
      dpi: 150,
      mapRect: { x: 40, y: 0, width: 920, height: 700 },
      margins: printMargins(150),
    });
    expect(top.map.y).toBe(top.mapTrim.y - 18);
    expect(top.map.x).toBe(top.mapTrim.x);
    expect(top.map.height).toBe(top.mapTrim.height + 18);
  });

  it('draws eight hairline crop marks on the trim lines, in the slug, clear of the bleed', () => {
    for (const dpi of [100, 150, 300]) {
      const size = outputSize('A3', 'landscape', dpi);
      const shop = plan({ ...size, dpi, margins: printMargins(dpi) });
      const marks = cropMarks(shop);
      expect(marks).toHaveLength(8);
      const page = { x: 0, y: 0, width: shop.width, height: shop.height };
      for (const m of marks) {
        expect(contains(page, m)).toBe(true);
        expect(intersects(m, shop.bleed)).toBe(false);
        expect(Math.min(m.width, m.height)).toBeLessThanOrEqual(Math.max(1, Math.round(dpi / 288)));
      }
      // Each trim edge has a mark on its line (the line runs through the mark) at both ends.
      for (const x of [shop.trim.x, shop.trim.x + shop.trim.width]) {
        expect(marks.filter((m) => m.height > m.width && on(x, m.x, m.width))).toHaveLength(2);
      }
      for (const y of [shop.trim.y, shop.trim.y + shop.trim.height]) {
        expect(marks.filter((m) => m.width > m.height && on(y, m.y, m.height))).toHaveLength(2);
      }
    }
    expect(cropMarks(plan())).toEqual([]);
  });
});
