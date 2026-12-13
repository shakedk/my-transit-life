// The export's arithmetic, pure (no browser): output size from paper and DPI, the DPI a device can
// manage, and how the map is cut into tiles and the poster into bands.
//
// How the print keeps the preview's look: the poster is drawn `cssWidth` CSS pixels wide with an
// integer pixel ratio `ratio` (output px = CSS px × ratio). Line widths, dots and labels are in
// poster units scaled by cssWidth / 1000 (src/map/layers.ts), the map zoom is
// zoomAtWidth(view.zoom, cssWidth), and transit-braid's lanes are pixels × meters-per-pixel, so
// the map has the same geometry in meters as the preview at any width (braid report §7).
// An integer ratio keeps every tile an exact number of CSS and device pixels, so tiles meet on
// whole pixels and leave no seams.
//
// Tiles: a grid of S × S output pixels anchored at the poster's top-left corner. Each tile renders
// S + 2·overlap pixels (the overlap absorbs edge effects and basemap labels near the cut) and
// copies its middle S × S, clipped to the map's box. Bands are the grid's rows across the whole
// poster: one band is painted (frame, map tiles, stickers), read out and compressed at a time, so
// no canvas is ever as big as the poster.

import {
  paperMm,
  paperPixels,
  POSTER_WIDTH_UNITS,
  type Orientation,
  type PaperSize,
} from '@/domain/paper';

export type ExportFormat = 'png' | 'pdf';

/**
 * The "Print shop" option (owner's answer 13): 3 mm of bleed on every side, which the paper and
 * the map run into (the map only where it reaches the poster's edge), and crop marks in a slug
 * outside it, clear of the bleed. Frame text keeps `safeMm` inside the trim. Still RGB.
 */
export const PRINT_SHOP = {
  bleedMm: 3,
  /** Frame text and badges stay this far inside the trim. */
  safeMm: 3,
  /** Crop marks start this far outside the bleed... */
  markGapMm: 1,
  /** ...and are this long, */
  markLengthMm: 5,
  /** ...and 0.25 pt thick (hairline, as print shops expect). */
  markWeightPt: 0.25,
  /** The page's margin around the trim: bleed, gap, mark, and 1 mm to spare. */
  slugMm: 10,
} as const;

/** The print-shop margins in output pixels at `dpi` (each side). */
export interface PrintMargins {
  /** Beyond the trim: the paper and the map run this far. */
  bleed: number;
  /** The page's margin around the trim (bleed plus room for the crop marks). */
  slug: number;
}

const mmToPx = (mm: number, dpi: number): number => Math.round((mm / 25.4) * dpi);

/** PRINT_SHOP's margins at `dpi`, in whole output pixels. */
export function printMargins(dpi: number): PrintMargins {
  return { bleed: mmToPx(PRINT_SHOP.bleedMm, dpi), slug: mmToPx(PRINT_SHOP.slugMm, dpi) };
}

/** The DPI choices the export dialog offers. */
export const DPI_CHOICES = [150, 200, 300] as const;
/** The DPI range the API accepts (anything else is clamped). */
export const DPI_RANGE = { min: 36, max: 600 } as const;

/** What this browser and device can manage (limits.ts measures it; tests pass their own). */
export interface DeviceLimits {
  /** Longest side a 2D canvas may have, in pixels (the band is as wide as the poster). */
  maxCanvasSide: number;
  /** Largest 2D canvas area, in pixels. */
  maxCanvasArea: number;
  /** Largest WebGL drawing buffer side: MAX_TEXTURE_SIZE, MAX_RENDERBUFFER_SIZE, viewport. */
  maxGlSize: number;
  /** Most output pixels per export (memory and time budget). */
  maxPixels: number;
  /** Largest band (poster width × band height), in pixels. */
  maxBandPixels: number;
  /** A phone or tablet, or little memory: smaller tiles and lower defaults. */
  lowMemory: boolean;
}

/** A desktop browser's limits, assumed until (or when) measuring is impossible. */
export const DESKTOP_LIMITS: DeviceLimits = {
  maxCanvasSide: 32_767,
  maxCanvasArea: 268_435_456,
  maxGlSize: 8192,
  maxPixels: 160_000_000,
  maxBandPixels: 48_000_000,
  lowMemory: false,
};

/** A phone's limits (iOS Safari caps canvases at 16.7 megapixels). */
export const MOBILE_LIMITS: DeviceLimits = {
  maxCanvasSide: 4096,
  maxCanvasArea: 16_777_216,
  maxGlSize: 4096,
  maxPixels: 40_000_000,
  maxBandPixels: 8_000_000,
  lowMemory: true,
};

/** The largest tile side (device px): bigger tiles mean fewer seams but more GPU memory. */
export const MAX_TILE_SIZE = 4096;
const LOW_MEMORY_TILE_SIZE = 2048;
/** Each tile renders this many CSS pixels beyond its edges (plain and street backgrounds). */
export const OVERLAP_CSS = { plain: 8, tiled: 32 } as const;

/** The default DPI for a paper size: 300 up to A2 (A1 on desktops), lower for the big sheets. */
export function defaultDpi(paper: PaperSize, lowMemory: boolean): number {
  if (paper === 'A0') return lowMemory ? 150 : 200;
  if (paper === 'A1') return lowMemory ? 200 : 300;
  return 300;
}

/** The poster's size in output pixels at `dpi` (ISO paper, rounded to whole pixels). */
export function outputSize(
  paper: PaperSize,
  orientation: Orientation,
  dpi: number,
): { width: number; height: number } {
  return paperPixels(paper, orientation, dpi);
}

/**
 * The highest whole DPI at which this paper fits the device's limits (with `marginMm` more on
 * every side: the print shop's slug).
 */
export function maxDpi(
  paper: PaperSize,
  orientation: Orientation,
  limits: DeviceLimits,
  marginMm = 0,
): number {
  const mm = paperMm(paper, orientation);
  const inches = {
    width: (mm.width + 2 * marginMm) / 25.4,
    height: (mm.height + 2 * marginMm) / 25.4,
  };
  // The band is as wide as the poster: one canvas side.
  const bySide = limits.maxCanvasSide / inches.width;
  // Total pixels: the memory and time budget.
  const byPixels = Math.sqrt(limits.maxPixels / (inches.width * inches.height));
  // At least a 256-row band must fit in a canvas.
  const byArea = limits.maxCanvasArea / 256 / inches.width;
  let dpi = Math.floor(Math.min(bySide, byPixels, byArea, DPI_RANGE.max));
  // Rounding the size can push it one pixel over: step down until it fits.
  while (dpi > DPI_RANGE.min) {
    const size = outputSize(paper, orientation, dpi);
    const extra = 2 * mmToPx(marginMm, dpi);
    const width = size.width + extra;
    if (width <= limits.maxCanvasSide && width * (size.height + extra) <= limits.maxPixels) break;
    dpi -= 1;
  }
  return Math.max(DPI_RANGE.min, dpi);
}

export interface ResolvedDpi {
  /** The DPI the export will use. */
  dpi: number;
  /** What was asked for (clamped to DPI_RANGE). */
  requested: number;
  /** True when the device's limits lowered it. */
  limited: boolean;
  /** The poster's size (the trim), output px. */
  width: number;
  height: number;
  /** The file's size: the trim, plus the print shop's slug on every side when asked. */
  page: { width: number; height: number };
  /** The print shop's margins, or null without them. */
  margins: PrintMargins | null;
}

/**
 * The DPI an export will really use: the request, lowered to what the device can manage (for the
 * whole page when `printShop` adds the bleed and crop marks).
 */
export function resolveDpi(
  paper: PaperSize,
  orientation: Orientation,
  requested: number,
  limits: DeviceLimits,
  printShop = false,
): ResolvedDpi {
  const asked = Math.round(
    Math.min(DPI_RANGE.max, Math.max(DPI_RANGE.min, Number.isFinite(requested) ? requested : 300)),
  );
  const marginMm = printShop ? PRINT_SHOP.slugMm : 0;
  const dpi = Math.min(asked, maxDpi(paper, orientation, limits, marginMm));
  const size = outputSize(paper, orientation, dpi);
  const margins = printShop ? printMargins(dpi) : null;
  const extra = 2 * (margins?.slug ?? 0);
  return {
    dpi,
    requested: asked,
    limited: dpi < asked,
    ...size,
    page: { width: size.width + extra, height: size.height + extra },
    margins,
  };
}

/** A rectangle in output pixels (whole numbers). */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExportTile {
  col: number;
  row: number;
  /** The tile's render area (S + 2·overlap square), output px; may reach beyond the map. */
  render: PixelRect;
  /** The part copied into the poster: the tile's middle, clipped to the map. */
  copy: PixelRect;
  /** The tile's center relative to the map's center, CSS px (x right, y down). */
  offsetCss: [number, number];
}

export interface ExportBand {
  index: number;
  /** First output row and number of rows. */
  y: number;
  height: number;
  /** The map tiles this band needs (none when the band misses the map). */
  tiles: ExportTile[];
}

export interface ExportPlan {
  /** The page (the file), output px: the trim plus the print shop's slug, if any. */
  width: number;
  height: number;
  /** The poster itself on the page (all of it without print-shop margins). */
  trim: PixelRect;
  /** What the paper color covers: the trim plus the bleed (the trim without margins). */
  bleed: PixelRect;
  /** The print shop's margins, or null. */
  margins: PrintMargins | null;
  dpi: number;
  /** Output pixels per poster unit. */
  scale: number;
  /** Device (output) pixels per CSS pixel: a whole number. */
  ratio: number;
  /** The poster's width in CSS pixels: line widths and the zoom follow it. */
  cssWidth: number;
  /** Where the map is drawn, output px: its box, run into the bleed where it meets the trim. */
  map: PixelRect;
  /** The map's box on the poster, output px (the view's center is its center). */
  mapTrim: PixelRect;
  /** The map's box in CSS px (labels are placed in this frame). */
  mapCss: { width: number; height: number };
  /** Tile geometry: inner size and overlap in output px, render size in output and CSS px. */
  tile: { inner: number; overlap: number; size: number; cssSize: number };
  bands: ExportBand[];
  /** Map tiles in all bands. */
  tileCount: number;
}

export interface PlanInput {
  /** The poster's (trim's) size, output px. */
  width: number;
  height: number;
  /** The print shop's margins (printMargins), or none. */
  margins?: PrintMargins | null | undefined;
  dpi: number;
  /** The map's box in poster units (computeFrame's map rect). */
  mapRect: { x: number; y: number; width: number; height: number };
  /** Street backgrounds get a wider overlap (their labels are placed per tile). */
  tiledBasemap: boolean;
  limits: DeviceLimits;
  /** Largest tile side in output px (tests use small tiles); default from the limits. */
  tileSize?: number | undefined;
}

/** The pixel ratio: whole, and about 1,000 CSS px of poster width (the preview's scale). */
export function pixelRatioFor(width: number): number {
  return Math.max(1, Math.round(width / POSTER_WIDTH_UNITS));
}

/** Plans an export: sizes, the map's box, tiles and bands (see the top of the file). */
export function planExport(input: PlanInput): ExportPlan {
  const { limits } = input;
  const trimW = input.width;
  const trimH = input.height;
  if (!(trimW > 0 && trimH > 0)) throw new RangeError('The poster has no size');
  const margins = input.margins ?? null;
  const slug = margins?.slug ?? 0;
  const bleedPx = margins?.bleed ?? 0;
  const width = trimW + 2 * slug;
  const height = trimH + 2 * slug;
  // Lines, labels and the zoom follow the poster's width, never the page's.
  const scale = trimW / POSTER_WIDTH_UNITS;
  const ratio = pixelRatioFor(trimW);
  const trim: PixelRect = { x: slug, y: slug, width: trimW, height: trimH };
  const bleed: PixelRect = {
    x: slug - bleedPx,
    y: slug - bleedPx,
    width: trimW + 2 * bleedPx,
    height: trimH + 2 * bleedPx,
  };

  const x0 = clampInt(Math.round(input.mapRect.x * scale), 0, trimW);
  const y0 = clampInt(Math.round(input.mapRect.y * scale), 0, trimH);
  const x1 = clampInt(Math.round((input.mapRect.x + input.mapRect.width) * scale), x0, trimW);
  const y1 = clampInt(Math.round((input.mapRect.y + input.mapRect.height) * scale), y0, trimH);
  const mapTrim: PixelRect = { x: slug + x0, y: slug + y0, width: x1 - x0, height: y1 - y0 };
  // Where the map meets the poster's edge, it runs on into the bleed.
  const left = x0 === 0 ? bleedPx : 0;
  const top = y0 === 0 ? bleedPx : 0;
  const right = x1 === trimW ? bleedPx : 0;
  const bottom = y1 === trimH ? bleedPx : 0;
  const map: PixelRect =
    mapTrim.width > 0 && mapTrim.height > 0
      ? {
          x: mapTrim.x - left,
          y: mapTrim.y - top,
          width: mapTrim.width + left + right,
          height: mapTrim.height + top + bottom,
        }
      : mapTrim;

  // Tile size: the GPU's limit, the requested size, and the band budget (bands are tile rows).
  const deviceMax = Math.min(
    limits.maxGlSize,
    limits.lowMemory ? LOW_MEMORY_TILE_SIZE : MAX_TILE_SIZE,
  );
  const byBand = Math.floor(Math.min(limits.maxBandPixels, limits.maxCanvasArea) / width);
  const size = Math.max(
    ratio * 4,
    Math.min(input.tileSize ?? deviceMax, deviceMax, Math.max(byBand, ratio * 4)),
  );
  // Overlap in whole CSS px, at most a quarter of the tile; the inner part a multiple of ratio.
  const sizeCss = Math.floor(size / ratio);
  const wantedOverlap = input.tiledBasemap ? OVERLAP_CSS.tiled : OVERLAP_CSS.plain;
  const overlapCss = Math.min(wantedOverlap, Math.floor(sizeCss / 4));
  const innerCss = Math.max(1, sizeCss - 2 * overlapCss);
  const inner = innerCss * ratio;
  const overlap = overlapCss * ratio;
  const tileSize = inner + 2 * overlap;

  // Tiles are placed relative to the map's box on the poster: its center is the view's center.
  const mapCx = mapTrim.x + mapTrim.width / 2;
  const mapCy = mapTrim.y + mapTrim.height / 2;
  const bands: ExportBand[] = [];
  let tileCount = 0;
  const cols = Math.ceil(width / inner);
  for (let row = 0, y = 0; y < height; row += 1, y += inner) {
    const bandHeight = Math.min(inner, height - y);
    const tiles: ExportTile[] = [];
    const bandTop = Math.max(y, map.y);
    const bandBottom = Math.min(y + bandHeight, map.y + map.height);
    if (bandBottom > bandTop && map.width > 0) {
      for (let col = 0; col < cols; col += 1) {
        const l = Math.max(col * inner, map.x);
        const r = Math.min((col + 1) * inner, map.x + map.width);
        if (r <= l) continue;
        tiles.push({
          col,
          row,
          render: { x: col * inner - overlap, y: y - overlap, width: tileSize, height: tileSize },
          copy: { x: l, y: bandTop, width: r - l, height: bandBottom - bandTop },
          offsetCss: [(col * inner + inner / 2 - mapCx) / ratio, (y + inner / 2 - mapCy) / ratio],
        });
      }
    }
    tileCount += tiles.length;
    bands.push({ index: row, y, height: bandHeight, tiles });
  }

  return {
    width,
    height,
    trim,
    bleed,
    margins,
    dpi: input.dpi,
    scale,
    ratio,
    cssWidth: trimW / ratio,
    map,
    mapTrim,
    mapCss: { width: mapTrim.width / ratio, height: mapTrim.height / ratio },
    tile: { inner, overlap, size: tileSize, cssSize: tileSize / ratio },
    bands,
    tileCount,
  };
}

/** The crop marks (filled rectangles, output px): two at each corner of the trim, in the slug. */
export function cropMarks(plan: Pick<ExportPlan, 'trim' | 'margins' | 'dpi'>): PixelRect[] {
  if (!plan.margins) return [];
  const { trim, margins, dpi } = plan;
  const weight = Math.max(1, Math.round((PRINT_SHOP.markWeightPt / 72) * dpi));
  const start = margins.bleed + mmToPx(PRINT_SHOP.markGapMm, dpi);
  const length = Math.max(1, Math.min(mmToPx(PRINT_SHOP.markLengthMm, dpi), margins.slug - start));
  const half = Math.floor(weight / 2);
  const marks: PixelRect[] = [];
  for (const x of [trim.x, trim.x + trim.width]) {
    // Vertical marks on the trim's left and right edges, above and below the page's bleed.
    marks.push({ x: x - half, y: trim.y - start - length, width: weight, height: length });
    marks.push({ x: x - half, y: trim.y + trim.height + start, width: weight, height: length });
  }
  for (const y of [trim.y, trim.y + trim.height]) {
    // Horizontal marks on the top and bottom edges, left and right of it.
    marks.push({ x: trim.x - start - length, y: y - half, width: length, height: weight });
    marks.push({ x: trim.x + trim.width + start, y: y - half, width: length, height: weight });
  }
  return marks;
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

/** Millimetres as PDF points (1 pt = 1/72 inch). */
export const mmToPoints = (mm: number): number => (mm * 72) / 25.4;

/** A4 → 595.28 × 841.89 points: the PDF page size for a paper (1 pt = 1/72 inch). */
export function pagePoints(
  paper: PaperSize,
  orientation: Orientation,
): { width: number; height: number } {
  const mm = paperMm(paper, orientation);
  return { width: (mm.width * 72) / 25.4, height: (mm.height * 72) / 25.4 };
}

/** Human file size: 12.3 MB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
