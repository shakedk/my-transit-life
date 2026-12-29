// The street map behind the routes, for the export: MapLibre (OpenFreeMap), in an offscreen box,
// at the export's pixel ratio, moved tile by tile, with each tile read only once every map tile
// under it has loaded and drawn.
//
// It mirrors src/map/tiled-basemap.ts (the screen's map: same style URL, same posterizeStyle
// options, same camera rules) and adds what printing needs: a fixed pixel ratio, a drawing buffer
// that survives being read (preserveDrawingBuffer), no fades, and an "idle" wait per tile.
// Keep the two in step when the screen's map options change.

import type { Basemap } from '@/domain/poster';
import { posterizeStyle, type StyleJson } from '@/map/basemap-style';
import { basemapLabels, basemapTone, openFreeMapStyleUrl } from '@/map/basemaps';
import type { DeckViewState } from '@/map/view';
import { abortError, raceAbort } from './abort';

export interface ExportBasemap {
  /** The map's canvas (device pixels: the tile size). */
  canvas: () => HTMLCanvasElement;
  /** Moves to a tile's view and waits until it is fully drawn. */
  show: (view: DeckViewState, signal: AbortSignal) => Promise<void>;
  /** The last tile error (offline, blocked), or null. */
  error: () => string | null;
  remove: () => void;
}

export interface ExportBasemapOptions {
  /** The poster's paper color (a faded map washes toward it). */
  paper: string;
  /** Device pixels per CSS pixel (whole). */
  pixelRatio: number;
  /** The tile's side in CSS pixels. */
  cssSize: number;
  view: DeckViewState;
  signal: AbortSignal;
}

/** Longest wait for one tile's map data before the tile is drawn with what has loaded. */
const TILE_TIMEOUT_MS = 30_000;

function isStyleJson(value: unknown): value is StyleJson {
  return (
    typeof value === 'object' && value !== null && 'layers' in value && Array.isArray(value.layers)
  );
}

interface IdleMap {
  once: (event: 'idle', listener: () => void) => unknown;
  off: (event: 'idle', listener: () => void) => unknown;
  loaded: () => boolean;
  areTilesLoaded: () => boolean;
  isMoving: () => boolean;
  triggerRepaint: () => void;
  jumpTo: (options: {
    center: [number, number];
    zoom: number;
    bearing: number;
    pitch: number;
  }) => unknown;
}

/** Resolves on the map's next `idle` (everything loaded and drawn), or after the timeout. */
async function idle(map: IdleMap, signal: AbortSignal): Promise<void> {
  let listener: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await raceAbort(
      new Promise<void>((resolve) => {
        listener = () => resolve();
        map.once('idle', listener);
        map.triggerRepaint();
        timer = setTimeout(resolve, TILE_TIMEOUT_MS);
      }),
      signal,
    );
  } finally {
    if (listener) map.off('idle', listener);
    if (timer !== null) clearTimeout(timer);
  }
}

function jump(map: IdleMap, view: DeckViewState): void {
  map.jumpTo({
    center: [view.longitude, view.latitude],
    zoom: view.zoom,
    bearing: view.bearing,
    pitch: 0,
  });
}

let maplibreWorkerSet = false;

/** Creates the export's street map in `container` (sized to one tile). */
export async function createExportBasemap(
  container: HTMLElement,
  basemap: Extract<Basemap, { kind: 'openfreemap' }>,
  options: ExportBasemapOptions,
): Promise<ExportBasemap> {
  if (options.signal.aborted) throw abortError();
  const maplibre = await import('maplibre-gl');
  await import('@/map/maplibre-css');
  if (!maplibreWorkerSet) {
    // As in tiled-basemap.ts: MapLibre 6 names its worker at run time; point it at the copy the
    // bundler emits for this URL.
    maplibre.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);
    maplibreWorkerSet = true;
  }
  const tone = basemapTone(basemap);
  const labels = basemapLabels(basemap);
  const device = options.cssSize * options.pixelRatio;
  let lastError: string | null = null;
  const map = new maplibre.Map({
    container,
    style: openFreeMapStyleUrl(basemap.style),
    transformStyle: (_previous, next) =>
      isStyleJson(next) ? posterizeStyle(next, { tone, labels, paper: options.paper }) : next,
    interactive: false,
    attributionControl: false,
    center: [options.view.longitude, options.view.latitude],
    zoom: options.view.zoom,
    bearing: options.view.bearing,
    pitch: 0,
    fadeDuration: 0,
    renderWorldCopies: false,
    pixelRatio: options.pixelRatio,
    maxCanvasSize: [device, device],
    maxTileCacheSize: 512,
    canvasContextAttributes: { preserveDrawingBuffer: true },
  });
  map.on('error', (event) => {
    lastError = event.error.message;
  });
  const remove = () => map.remove();
  try {
    await idle(map, options.signal);
  } catch (error) {
    remove();
    throw error;
  }
  return {
    canvas: () => map.getCanvas(),
    show: async (view, signal) => {
      jump(map, view);
      await idle(map, signal);
    },
    error: () => lastError,
    remove,
  };
}
