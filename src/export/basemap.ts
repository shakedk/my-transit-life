// The street map behind the routes, for the export: MapLibre (OpenFreeMap) or Mapbox, in an
// offscreen box, at the export's pixel ratio, moved tile by tile, with each tile read only once
// every map tile under it has loaded and drawn.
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

type TiledBasemap = Exclude<Basemap, { kind: 'plain' }>;

export interface ExportBasemap {
  /** The map's canvas (device pixels: the tile size). */
  canvas: () => HTMLCanvasElement;
  /** Moves to a tile's view and waits until it is fully drawn. */
  show: (view: DeckViewState, signal: AbortSignal) => Promise<void>;
  /** The Mapbox wordmark the poster must carry, or null (OpenFreeMap). */
  logo: () => HTMLImageElement | null;
  /** The last tile error (offline, blocked, bad token), or null. */
  error: () => string | null;
  remove: () => void;
}

export interface ExportBasemapOptions {
  token: string | null;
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

async function createMapLibre(
  container: HTMLElement,
  basemap: Extract<Basemap, { kind: 'openfreemap' }>,
  options: ExportBasemapOptions,
): Promise<ExportBasemap> {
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
    logo: () => null,
    error: () => lastError,
    remove,
  };
}

/**
 * Mapbox GL v3 has no pixel ratio option: it reads window.devicePixelRatio. For the export's
 * map only, the page reports the export's ratio while the map lives (restored on remove).
 */
function overrideDevicePixelRatio(ratio: number): () => void {
  const own = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => ratio });
  return () => {
    if (own) Object.defineProperty(window, 'devicePixelRatio', own);
    else Reflect.deleteProperty(window, 'devicePixelRatio');
  };
}

/** The wordmark Mapbox's own stylesheet draws in its logo control (a data: SVG). */
async function mapboxLogo(container: HTMLElement): Promise<HTMLImageElement | null> {
  const element = container.querySelector('.mapboxgl-ctrl-logo');
  if (!element) return null;
  const match = /url\("?(data:image\/svg\+xml[^")]*)"?\)/.exec(
    getComputedStyle(element).backgroundImage,
  );
  if (!match?.[1]) return null;
  const image = new Image();
  image.src = match[1];
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

async function createMapbox(
  container: HTMLElement,
  basemap: Extract<Basemap, { kind: 'mapbox' }>,
  options: ExportBasemapOptions,
): Promise<ExportBasemap | null> {
  if (!options.token) return null;
  const { default: mapboxgl } = await import('mapbox-gl');
  await import('@/map/mapbox-css');
  mapboxgl.accessToken = options.token;
  const restore = overrideDevicePixelRatio(options.pixelRatio);
  let lastError: string | null = null;
  let map: InstanceType<typeof mapboxgl.Map>;
  try {
    map = new mapboxgl.Map({
      container,
      style: `mapbox://styles/${basemap.styleId}`,
      interactive: false,
      attributionControl: false,
      projection: 'mercator',
      center: [options.view.longitude, options.view.latitude],
      zoom: options.view.zoom,
      bearing: options.view.bearing,
      pitch: 0,
      fadeDuration: 0,
      renderWorldCopies: false,
      preserveDrawingBuffer: true,
      maxTileCacheSize: 512,
    });
  } catch (error) {
    restore();
    throw error;
  }
  map.on('error', (event: { error?: { message?: string } }) => {
    lastError = event.error?.message ?? 'Mapbox failed to load';
  });
  // As tiled-basemap.ts: the map's own names, as the document asks (hidden after style load).
  const labels = basemapLabels(basemap);
  map.on('style.load', () => {
    for (const layer of map.getStyle()?.layers ?? []) {
      if (layer.type !== 'symbol') continue;
      const keep =
        labels === 'all'
          ? !/poi|road|transit|airport|shield|ferry|path|housenum/.test(layer.id)
          : labels === 'minimal' && /water|settlement-subdivision/.test(layer.id);
      if (!keep) map.setLayoutProperty(layer.id, 'visibility', 'none');
    }
  });
  const remove = () => {
    map.remove();
    restore();
  };
  let logo: HTMLImageElement | null = null;
  try {
    await idle(map, options.signal);
    logo = await mapboxLogo(container);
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
    logo: () => logo,
    error: () => lastError,
    remove,
  };
}

/**
 * Creates the export's street map in `container` (sized to one tile), or null when there is
 * none to draw (Mapbox without a token: the poster shows the fallback color, as on screen).
 */
export async function createExportBasemap(
  container: HTMLElement,
  basemap: TiledBasemap,
  options: ExportBasemapOptions,
): Promise<ExportBasemap | null> {
  if (options.signal.aborted) throw abortError();
  return basemap.kind === 'openfreemap'
    ? createMapLibre(container, basemap, options)
    : createMapbox(container, basemap, options);
}
