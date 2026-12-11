// exportPoster: a print-ready PNG or PDF of a poster, made in the browser.
//
//   1. Size: paper and DPI → pixels, lowered to what this device can manage (plan.ts, limits.ts).
//   2. Frame: the same computeFrame + fitFrame + canvasMeasure as the screen, after the fonts load.
//   3. Bands: the poster is painted one horizontal band at a time on one canvas: paper, the
//      frame under the map, the map's tiles (map-renderer.ts), the Mapbox logo when Mapbox, the
//      frame over the map, the stickers. Each band is read out in strips and streamed to the
//      encoder (a worker), so no canvas is ever as big as the poster.
//   4. File: the encoder's zlib stream becomes the PNG's IDAT chunks or the PDF's image.
// Cancel with `signal`: the promise rejects with an AbortError and everything is cleaned up.

import { paperMm } from '@/domain/paper';
import type { PaperSize } from '@/domain/paper';
import type { Poster } from '@/domain/poster';
import { basemapAttribution, basemapBackground } from '@/map/basemaps';
import type { LaneSnapshot } from '@/map/lanes';
import { checkMapboxToken, usableMapboxToken } from '@/map/mapbox-token';
import { computeFrame } from '@/poster/compute-frame';
import { displayText, fitFrame, type FittedFrame } from '@/poster/fit-frame';
import { labelObstacles } from '@/poster/label-obstacles';
import type { PosterFrame } from '@/poster/layout-spec';
import type { RenderLayoutId } from '@/poster/layouts';
import { canvasMeasure } from '@/poster/measure';
import { posterAttribution } from '@/poster/content';
import { sleep, throwIfAborted } from './abort';
import { loadPosterFonts, loadStickers, type StickerImages } from './assets';
import { createStreamEncoder, type StreamEncoder } from './encode-client';
import { probeLimits } from './limits';
import { MapRenderer } from './map-renderer';
import {
  frameTextRuns,
  paintCropMarks,
  paintItems,
  paintPaper,
  paintStickers,
  type PaintOptions,
} from './paint-frame';
import { buildPdf } from './pdf';
import {
  cropMarks,
  defaultDpi,
  planExport,
  PRINT_SHOP,
  resolveDpi,
  type PixelRect,
  type DeviceLimits,
  type ExportFormat,
  type ExportPlan,
  type ResolvedDpi,
} from './plan';
import { pngParts } from './png';
import { printShopFrame, printShopUnits } from './print-shop';

export interface ExportProgress {
  phase: 'prepare' | 'map' | 'encode' | 'finish';
  /** 0–1, for a progress bar. */
  fraction: number;
  /** What is happening, for people. */
  message: string;
  tilesDone: number;
  tiles: number;
  /** The output's size and DPI (known from the first report on). */
  width: number;
  height: number;
  dpi: number;
}

export interface ExportOptions {
  format: ExportFormat;
  /** Paper size; default: the poster's. (A sizes share an aspect, so the layout is the same.) */
  paper?: PaperSize | undefined;
  /**
   * For a print shop: 3 mm of bleed on every side (the paper and the map run into it), crop
   * marks outside it, frame text kept in the safe area, and (PDF) a TrimBox and BleedBox. The
   * file is the trim plus a 10 mm slug on every side. See PRINT_SHOP in plan.ts.
   */
  printShop?: boolean | undefined;
  /** Dots per inch; default: defaultDpi(paper). Lowered if the device cannot manage it. */
  dpi?: number | undefined;
  signal?: AbortSignal | undefined;
  onProgress?: ((progress: ExportProgress) => void) | undefined;
  /** Something was left out or drawn differently (a sticker that failed to load, …). */
  onWarning?: ((message: string) => void) | undefined;
  /**
   * A small picture of the finished file (THUMBNAIL_WIDTH px wide, the same pixels scaled down),
   * handed over once the file is made: the dialog shows it beside Preview and Download.
   */
  onThumbnail?: ((thumbnail: HTMLCanvasElement) => void) | undefined;
  /** NEXT_PUBLIC_MAPBOX_TOKEN when set: without it a Mapbox background prints its color only. */
  mapboxToken?: string | null | undefined;
  /** Uploaded sticker images by asset id (blob: URLs), as the editor gives PosterView. */
  stickerImages?: StickerImages | undefined;
  /** PosterView's layoutOverride (a layout the schema does not have yet). */
  layoutId?: RenderLayoutId | undefined;
  /**
   * The lanes the editor's map drew (PosterView's onLanes). The export draws them as they are
   * when they fit the poster, so routes sharing a street sit in the same order as on screen;
   * without them (or when they no longer fit) it lays the lines out itself.
   */
  lanes?: LaneSnapshot | null | undefined;
  /** Largest map tile side in pixels (tests); default: what the GPU allows, up to 4096. */
  tileSize?: number | undefined;
  /** The device's limits; default: measured (limits.ts). */
  limits?: DeviceLimits | undefined;
  /** Encode in a worker (default true). */
  useWorker?: boolean | undefined;
}

export class ExportError extends Error {
  readonly code: 'too-large' | 'no-webgl' | 'failed';
  constructor(code: ExportError['code'], message: string) {
    super(message);
    this.name = 'ExportError';
    this.code = code;
  }
}

/** The thumbnail's width in pixels (onThumbnail). */
export const THUMBNAIL_WIDTH = 360;

/**
 * Copies a painted band into the thumbnail, scaled. Each band also copies some of the rows its
 * canvas painted above and below it (the band margin, the same picture), so the bands overlap
 * and no faint seam shows where they meet.
 */
function addToThumbnail(
  thumb: CanvasRenderingContext2D,
  band: CanvasRenderingContext2D,
  rows: { y: number; height: number },
  pageWidth: number,
): void {
  const k = thumb.canvas.width / pageWidth;
  const extra = Math.min(BAND_MARGIN, Math.ceil(2 / k));
  thumb.drawImage(
    band.canvas,
    0,
    BAND_MARGIN - extra,
    pageWidth,
    rows.height + 2 * extra,
    0,
    (rows.y - extra) * k,
    thumb.canvas.width,
    (rows.height + 2 * extra) * k,
  );
}

/** Rows read from the band canvas and sent to the encoder at a time. */
const STRIP_ROWS = 256;
/**
 * Rows painted above and below each band and thrown away: text and shapes that cross a band's
 * edge are then drawn with the same context in both bands (canvas anti-aliasing near a canvas
 * edge can differ, which showed as faint seams through big letters).
 */
const BAND_MARGIN = 64;

/** The poster as it will be exported: on the chosen paper. */
function onPaper(poster: Poster, paper: PaperSize): Poster {
  return paper === poster.layout.paper
    ? poster
    : { ...poster, layout: { ...poster.layout, paper } };
}

/** The size an export will have: the requested DPI lowered to the device's limits. */
export function exportSize(
  poster: Poster,
  options: {
    paper?: PaperSize | undefined;
    dpi?: number | undefined;
    limits?: DeviceLimits;
    printShop?: boolean | undefined;
  },
): ResolvedDpi {
  const limits = options.limits ?? probeLimits();
  const paper = options.paper ?? poster.layout.paper;
  return resolveDpi(
    paper,
    poster.layout.orientation,
    options.dpi ?? defaultDpi(paper, limits.lowMemory),
    limits,
    options.printShop ?? false,
  );
}

/** Every string the frame shows (to load the font files their characters need). */
function frameTexts(frame: PosterFrame, poster: Poster): string[] {
  const texts: string[] = poster.stops.map((s) => s.label.text);
  for (const item of [...frame.under, ...frame.over]) {
    if (item.kind === 'text' || item.kind === 'badge')
      texts.push(displayText(item.text, item.style));
    if (item.kind === 'legend') {
      for (const e of item.entries) texts.push(displayText(`${e.label} ${e.detail}`, item.style));
      texts.push('+0123456789 more');
    }
  }
  return texts;
}

/** A canvas `width` × `height` that really works (drawn on and read back), or null. */
function createBandCanvas(width: number, height: number): CanvasRenderingContext2D | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(width - 1, height - 1, 1, 1);
    const pixel = ctx.getImageData(width - 1, height - 1, 1, 1).data;
    if (pixel[0] !== 255) throw new Error('unreadable');
    return ctx;
  } catch {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }
}

/**
 * The Mapbox wordmark's box (output px): bottom left of the map's box on the poster (never in
 * the bleed), a legible physical size.
 */
function logoRect(plan: ExportPlan, paperWidthMm: number, aspect: number) {
  const widthMm = Math.max(22, paperWidthMm * 0.05);
  const width = Math.round((widthMm / 25.4) * plan.dpi);
  const height = Math.round(width * aspect);
  const margin = Math.round(height * 0.45) + safeInset(plan);
  const box = plan.mapTrim;
  return { x: box.x + margin, y: box.y + box.height - margin - height, width, height };
}

/** The print shop's safe margin in output px (0 without one). */
function safeInset(plan: ExportPlan): number {
  return plan.margins ? Math.round((PRINT_SHOP.safeMm / 25.4) * plan.dpi) : 0;
}

interface Session {
  renderer: MapRenderer | null;
  encoder: StreamEncoder | null;
  band: CanvasRenderingContext2D | null;
}

/**
 * Paints one band (see the top of the file) on `ctx`, whose first row is output row
 * band.y − BAND_MARGIN.
 */
async function paintBand(
  ctx: CanvasRenderingContext2D,
  band: ExportPlan['bands'][number],
  plan: ExportPlan,
  fitted: FittedFrame,
  session: Session,
  extras: {
    stickers: Parameters<typeof paintStickers>[1];
    logo: HTMLImageElement | null;
    paperWidthMm: number;
    marks: readonly PixelRect[];
    onTile: () => void;
  },
): Promise<void> {
  const top0 = band.y - BAND_MARGIN;
  const rows = band.height + 2 * BAND_MARGIN;
  // The poster is painted at the trim's place on the page (moved right by the slug, if any).
  const { trim } = plan;
  const o: PaintOptions = { scale: plan.scale, offsetY: top0 - trim.y };
  const onPoster = (paint: () => void) => {
    ctx.save();
    ctx.translate(trim.x, 0);
    paint();
    ctx.restore();
  };
  if (plan.margins) {
    // White page, the paper color over the trim and its bleed.
    paintPaper(ctx, { background: '#ffffff' }, { width: plan.width, height: rows });
    ctx.save();
    ctx.fillStyle = fitted.background;
    ctx.fillRect(plan.bleed.x, plan.bleed.y - top0, plan.bleed.width, plan.bleed.height);
    ctx.restore();
  } else {
    paintPaper(ctx, fitted, { width: plan.width, height: rows });
  }
  onPoster(() => paintItems(ctx, fitted.under, o));
  // The map's own background, then its tiles.
  const { map } = plan;
  const top = Math.max(map.y, band.y);
  const bottom = Math.min(map.y + map.height, band.y + band.height);
  if (bottom > top && map.width > 0) {
    ctx.save();
    ctx.fillStyle = fitted.map.background;
    ctx.fillRect(map.x, top - top0, map.width, bottom - top);
    ctx.restore();
    for (const tile of band.tiles) {
      if (!session.renderer) break;
      // oxlint-disable-next-line no-await-in-loop -- tiles share one offscreen map: one at a time
      await session.renderer.renderTile(tile, ctx, top0);
      extras.onTile();
    }
    if (extras.logo) {
      const aspect = extras.logo.naturalHeight / Math.max(1, extras.logo.naturalWidth) || 23 / 88;
      const r = logoRect(plan, extras.paperWidthMm, aspect);
      ctx.save();
      ctx.beginPath();
      ctx.rect(plan.mapTrim.x, plan.mapTrim.y - top0, plan.mapTrim.width, plan.mapTrim.height);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(extras.logo, r.x, r.y - top0, r.width, r.height);
      ctx.restore();
    }
  }
  onPoster(() => {
    paintItems(ctx, fitted.over, o);
    paintStickers(ctx, extras.stickers, { width: trim.width, height: trim.height }, o.offsetY);
  });
  paintCropMarks(ctx, extras.marks, top0);
}

/**
 * Exports `poster` as a PNG or PDF Blob (see the top of the file). Rejects with an AbortError
 * when cancelled, or an ExportError.
 */
export async function exportPoster(poster: Poster, options: ExportOptions): Promise<Blob> {
  const signal = options.signal ?? new AbortController().signal;
  throwIfAborted(signal);
  const warn = (message: string) => options.onWarning?.(message);
  const limits = options.limits ?? probeLimits();
  const paper = options.paper ?? poster.layout.paper;
  const doc = onPaper(poster, paper);
  const printShop = options.printShop ?? false;
  const size = exportSize(doc, { paper, dpi: options.dpi, limits, printShop });
  if (size.limited) {
    warn(
      `This browser can make ${paper} at up to ${size.dpi} dpi, so the file is ${size.dpi} dpi (${size.page.width} × ${size.page.height} px).`,
    );
  }

  let tilesDone = 0;
  let tiles = 0;
  const report = (phase: ExportProgress['phase'], fraction: number, message: string) =>
    options.onProgress?.({
      phase,
      fraction: Math.max(0, Math.min(1, fraction)),
      message,
      tilesDone,
      tiles,
      width: size.page.width,
      height: size.page.height,
      dpi: size.dpi,
    });
  report('prepare', 0, 'Loading fonts and images');

  // The frame, exactly as the screen computes it (no stand-in text).
  // A Mapbox map only with a token Mapbox accepted (cached from the screen's check): a revoked
  // token prints the fallback color and no Mapbox credit, as the screen shows it.
  const rawToken = options.mapboxToken ?? null;
  const token =
    doc.basemap.kind === 'mapbox' && rawToken
      ? usableMapboxToken(rawToken, await checkMapboxToken(rawToken))
      : rawToken;
  const mapBackground = basemapBackground(doc.basemap, doc.palette.paper);
  const mapCredit =
    doc.basemap.kind === 'mapbox' && !token ? null : basemapAttribution(doc.basemap);
  const screenFrame = computeFrame(doc, {
    mapBackground,
    mapAttribution: mapCredit,
    layoutId: options.layoutId,
    placeholders: false,
  });
  // A print shop's trim may be off by the bleed: text moves into the safe area (print-shop.ts).
  const shop = printShopUnits(paper, doc.layout.orientation);
  const frame = printShop ? printShopFrame(screenFrame, shop.safe, shop.bleed) : screenFrame;
  await loadPosterFonts(doc, frameTexts(frame, doc), signal);
  const fitted = fitFrame(frame, canvasMeasure);
  const stickers = await loadStickers(doc, options.stickerImages, signal, warn);

  const session: Session = { renderer: null, encoder: null, band: null };
  try {
    // A band canvas that really works: halve the tiles (bands are tile rows) until one does.
    let plan: ExportPlan | null = null;
    for (let tileSize = options.tileSize; ;) {
      const candidate = planExport({
        width: size.width,
        height: size.height,
        margins: size.margins,
        dpi: size.dpi,
        mapRect: frame.map.rect,
        tiledBasemap: doc.basemap.kind !== 'plain',
        limits,
        tileSize,
      });
      session.band = createBandCanvas(candidate.width, candidate.tile.inner + 2 * BAND_MARGIN);
      if (session.band) {
        plan = candidate;
        break;
      }
      if (candidate.tile.size <= 256) break;
      tileSize = Math.floor(candidate.tile.size / 2);
    }
    if (!plan || !session.band) {
      throw new ExportError(
        'too-large',
        `This browser cannot make a canvas ${size.page.width} px wide. Try a lower DPI.`,
      );
    }
    tiles = plan.tileCount;
    if (tiles > 0 && limits.maxGlSize <= 0) {
      throw new ExportError('no-webgl', 'This browser has no WebGL 2, which the map needs.');
    }
    report('prepare', 0.03, 'Starting the map');
    session.renderer =
      tiles > 0
        ? await MapRenderer.create({
            poster: doc,
            plan,
            mapBackground,
            mapboxToken: token,
            // Stickers and cards over the map, as on screen: labels keep out from under them.
            labelObstacles: labelObstacles(frame, doc.stickers, plan.cssWidth / 1000),
            lanes: options.lanes,
            signal,
            onWarning: warn,
          })
        : null;
    session.encoder = await createStreamEncoder({
      width: plan.width,
      useWorker: options.useWorker,
      signal,
    });

    const paperWidthMm = paperMm(paper, doc.layout.orientation).width;
    const marks = cropMarks(plan);
    const ctx = session.band;
    const encoder = session.encoder;
    const thumbnail = options.onThumbnail ? document.createElement('canvas') : null;
    const thumbCtx = thumbnail?.getContext('2d') ?? null;
    if (thumbnail && thumbCtx) {
      thumbnail.width = THUMBNAIL_WIDTH;
      thumbnail.height = Math.max(1, Math.round((THUMBNAIL_WIDTH * plan.height) / plan.width));
      thumbCtx.imageSmoothingEnabled = true;
      thumbCtx.imageSmoothingQuality = 'high';
    }
    const progress = () => {
      const mapPart = tiles > 0 ? tilesDone / tiles : 1;
      const encoded = encoder.rows() / plan.height;
      return 0.05 + 0.9 * (tiles > 0 ? 0.8 * mapPart + 0.2 * encoded : encoded);
    };
    for (const band of plan.bands) {
      throwIfAborted(signal);
      // oxlint-disable-next-line no-await-in-loop -- bands share one canvas: one at a time, in order
      await paintBand(ctx, band, plan, fitted, session, {
        stickers,
        logo: session.renderer?.logo() ?? null,
        paperWidthMm,
        marks,
        onTile: () => {
          tilesDone += 1;
          report('map', progress(), `Drawing the map: tile ${tilesDone} of ${tiles}`);
        },
      });
      if (thumbCtx) addToThumbnail(thumbCtx, ctx, band, plan.width);
      for (let y = 0; y < band.height; y += STRIP_ROWS) {
        const rows = Math.min(STRIP_ROWS, band.height - y);
        const strip = ctx.getImageData(0, BAND_MARGIN + y, plan.width, rows);
        // oxlint-disable-next-line no-await-in-loop -- rows must reach the encoder in order
        await encoder.push(strip.data, rows);
        throwIfAborted(signal);
      }
      report(
        tiles > 0 && tilesDone < tiles ? 'map' : 'encode',
        progress(),
        tiles > 0 && tilesDone < tiles
          ? `Drawing the map: tile ${tilesDone} of ${tiles}`
          : 'Compressing the image',
      );
      // Let the page paint between bands.
      // oxlint-disable-next-line no-await-in-loop -- a pause between bands, on purpose
      await sleep(0, signal);
    }
    const basemapError = session.renderer?.basemapError();
    if (basemapError) warn(`The street map did not load everywhere: ${basemapError}`);
    report('encode', 0.95, 'Compressing the image');
    const zlib = await encoder.finish();
    throwIfAborted(signal);
    report('finish', 0.97, options.format === 'pdf' ? 'Writing the PDF' : 'Writing the PNG');

    const title = doc.text.title.trim() || doc.name.trim() || 'Transit Life poster';
    const credits = posterAttribution(doc, mapCredit);
    let blob: Blob;
    if (options.format === 'png') {
      const parts = pngParts(
        {
          width: plan.width,
          height: plan.height,
          dpi: plan.dpi,
          text: {
            Title: title,
            Software: 'Transit Life (transitlife.co)',
            Copyright: credits,
            ...(printShop ? { Comment: printShopNote(paper, doc.layout.orientation) } : {}),
          },
        },
        zlib,
      );
      blob = new Blob(parts, { type: 'image/png' });
    } else {
      const bytes = await buildPdf({
        width: plan.width,
        height: plan.height,
        paper,
        orientation: doc.layout.orientation,
        zlib,
        title,
        subject: credits ? `Transit Life poster. ${credits}` : 'Transit Life poster',
        keywords: ['transit', 'poster', doc.network?.name ?? ''].filter(Boolean),
        textRuns: frameTextRuns(fitted, canvasMeasure),
        printShop: printShop ? { slugMm: PRINT_SHOP.slugMm, bleedMm: PRINT_SHOP.bleedMm } : null,
      });
      blob = new Blob([bytes], { type: 'application/pdf' });
    }
    if (thumbnail && thumbCtx) options.onThumbnail?.(thumbnail);
    report('finish', 1, 'Done');
    return blob;
  } finally {
    session.renderer?.destroy();
    session.encoder?.dispose();
    if (session.band) {
      session.band.canvas.width = 0;
      session.band.canvas.height = 0;
    }
  }
}

/** What a print-shop PNG says about itself (its Comment): the trim, the bleed, the marks. */
function printShopNote(paper: PaperSize, orientation: Poster['layout']['orientation']): string {
  const mm = paperMm(paper, orientation);
  return `Print shop file: trim ${mm.width} × ${mm.height} mm (${paper}) in the middle, ${PRINT_SHOP.bleedMm} mm bleed on every side, crop marks at the trim in a ${PRINT_SHOP.slugMm} mm margin. RGB.`;
}

/** A file name for an export: "berlin-u-bahn-a2-300dpi.png" ("…-300dpi-bleed.pdf" for a shop). */
export function exportFileName(
  poster: Poster,
  paper: PaperSize,
  dpi: number,
  format: ExportFormat,
  printShop = false,
): string {
  const base =
    (poster.text.title.trim() || poster.name.trim() || 'poster')
      .normalize('NFKD')
      .replaceAll(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-+|-+$/g, '')
      .slice(0, 60) || 'poster';
  return `${base}-${paper.toLowerCase()}-${dpi}dpi${printShop ? '-bleed' : ''}.${format}`;
}
