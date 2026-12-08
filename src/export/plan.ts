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

/** The highest whole DPI at which this paper fits the device's limits. */
export function maxDpi(paper: PaperSize, orientation: Orientation, limits: DeviceLimits): number {
  const mm = paperMm(paper, orientation);
  const inches = { width: mm.width / 25.4, height: mm.height / 25.4 };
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
    if (size.width <= limits.maxCanvasSide && size.width * size.height <= limits.maxPixels) break;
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
  width: number;
  height: number;
}

/** The DPI an export will really use: the request, lowered to what the device can manage. */
export function resolveDpi(
  paper: PaperSize,
  orientation: Orientation,
  requested: number,
  limits: DeviceLimits,
): ResolvedDpi {
  const asked = Math.round(
    Math.min(DPI_RANGE.max, Math.max(DPI_RANGE.min, Number.isFinite(requested) ? requested : 300)),
  );
  const dpi = Math.min(asked, maxDpi(paper, orientation, limits));
  return { dpi, requested: asked, limited: dpi < asked, ...outputSize(paper, orientation, dpi) };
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
  width: number;
  height: number;
  dpi: number;
  /** Output pixels per poster unit. */
  scale: number;
  /** Device (output) pixels per CSS pixel: a whole number. */
  ratio: number;
  /** The poster's width in CSS pixels: line widths and the zoom follow it. */
  cssWidth: number;
  /** The map's box, output px. */
  map: PixelRect;
  /** The map's box in CSS px (labels are placed in this frame). */
  mapCss: { width: number; height: number };
  /** Tile geometry: inner size and overlap in output px, render size in output and CSS px. */
  tile: { inner: number; overlap: number; size: number; cssSize: number };
  bands: ExportBand[];
  /** Map tiles in all bands. */
  tileCount: number;
}

export interface PlanInput {
  width: number;
  height: number;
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
  const { width, height, limits } = input;
  if (!(width > 0 && height > 0)) throw new RangeError('The poster has no size');
  const scale = width / POSTER_WIDTH_UNITS;
  const ratio = pixelRatioFor(width);

  const x0 = clampInt(Math.round(input.mapRect.x * scale), 0, width);
  const y0 = clampInt(Math.round(input.mapRect.y * scale), 0, height);
  const x1 = clampInt(Math.round((input.mapRect.x + input.mapRect.width) * scale), x0, width);
  const y1 = clampInt(Math.round((input.mapRect.y + input.mapRect.height) * scale), y0, height);
  const map: PixelRect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };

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

  const mapCx = map.x + map.width / 2;
  const mapCy = map.y + map.height / 2;
  const bands: ExportBand[] = [];
  let tileCount = 0;
  const cols = Math.ceil(width / inner);
  for (let row = 0, y = 0; y < height; row += 1, y += inner) {
    const bandHeight = Math.min(inner, height - y);
    const tiles: ExportTile[] = [];
    const top = Math.max(y, map.y);
    const bottom = Math.min(y + bandHeight, map.y + map.height);
    if (bottom > top && map.width > 0) {
      for (let col = 0; col < cols; col += 1) {
        const left = Math.max(col * inner, map.x);
        const right = Math.min((col + 1) * inner, map.x + map.width);
        if (right <= left) continue;
        tiles.push({
          col,
          row,
          render: { x: col * inner - overlap, y: y - overlap, width: tileSize, height: tileSize },
          copy: { x: left, y: top, width: right - left, height: bottom - top },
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
    dpi: input.dpi,
    scale,
    ratio,
    cssWidth: width / ratio,
    map,
    mapCss: { width: map.width / ratio, height: map.height / ratio },
    tile: { inner, overlap, size: tileSize, cssSize: tileSize / ratio },
    bands,
    tileCount,
  };
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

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
