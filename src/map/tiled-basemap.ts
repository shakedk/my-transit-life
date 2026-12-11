// The street-map background behind deck.gl: MapLibre GL with OpenFreeMap styles, or Mapbox GL v3
// with a token. The basemap is passive: it takes no input and only follows deck.gl's view
// (deck.gl owns panning, zooming and dragging for every background, so the plain and the tiled
// ones behave the same). Both libraries are imported on demand, in the browser only.
// Interleaving: deck.gl draws on its own canvas above the map (not inside the map's GL context):
// deck 9.4's interleaved mode breaks with MapLibre 6, and two canvases are what the tiled export
// composites anyway (export research §1).

import type { Basemap } from '@/domain/poster';
import { posterizeStyle, type StyleJson } from './basemap-style';
import { basemapLabels, basemapTone, openFreeMapStyleUrl } from './basemaps';
import type { DeckViewState } from './view';

export interface BasemapHandle {
  /** Moves the map to deck.gl's view. */
  jumpTo: (view: DeckViewState) => void;
  /** The container changed size. */
  resize: () => void;
  /** Frees the map (its GL context and workers). */
  remove: () => void;
}

export interface TiledBasemapOptions {
  token: string | null;
  /** The poster's paper color (a faded map washes toward it). */
  paper: string;
  view: DeckViewState;
  /** Tiles failed (offline, blocked, bad token). The fallback color stays visible. */
  onError: (message: string) => void;
  /** A frame with tiles is drawn and nothing is loading (every time: it clears old errors). */
  onReady: () => void;
}

type TiledBasemap = Exclude<Basemap, { kind: 'plain' }>;

/** True when the value looks like a MapLibre style (an object with a `layers` array). */
function isStyleJson(value: unknown): value is StyleJson {
  return (
    typeof value === 'object' && value !== null && 'layers' in value && Array.isArray(value.layers)
  );
}

let maplibreWorkerSet = false;

async function createMapLibre(
  container: HTMLElement,
  basemap: Extract<Basemap, { kind: 'openfreemap' }>,
  options: TiledBasemapOptions,
): Promise<BasemapHandle> {
  const maplibre = await import('maplibre-gl');
  await import('./maplibre-css');
  if (!maplibreWorkerSet) {
    // MapLibre 6 names its worker file at run time, so bundlers do not copy it: point it at the
    // copy the bundler emits for this URL (transit-braid AGENTS.md).
    maplibre.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);
    maplibreWorkerSet = true;
  }
  const tone = basemapTone(basemap);
  const labels = basemapLabels(basemap);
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
  });
  map.on('error', (event) => options.onError(event.error.message));
  // Every idle, not just the first: a later idle clears an error from a passing tile failure.
  map.on('idle', () => options.onReady());
  return {
    jumpTo: (view) =>
      map.jumpTo({
        center: [view.longitude, view.latitude],
        zoom: view.zoom,
        bearing: view.bearing,
        pitch: 0,
      }),
    resize: () => map.resize(),
    remove: () => map.remove(),
  };
}

async function createMapbox(
  container: HTMLElement,
  basemap: Extract<Basemap, { kind: 'mapbox' }>,
  options: TiledBasemapOptions,
): Promise<BasemapHandle | null> {
  // Mapbox GL v3 draws nothing without a valid token (braid report §0): the fallback color shows.
  if (!options.token) return null;
  const { default: mapboxgl } = await import('mapbox-gl');
  await import('./mapbox-css');
  mapboxgl.accessToken = options.token;
  const map = new mapboxgl.Map({
    container,
    style: `mapbox://styles/${basemap.styleId}`,
    interactive: false,
    // We print the required credit on the poster; the Mapbox logo control stays (required).
    attributionControl: false,
    projection: 'mercator',
    center: [options.view.longitude, options.view.latitude],
    zoom: options.view.zoom,
    bearing: options.view.bearing,
    pitch: 0,
    fadeDuration: 0,
  });
  map.on('error', (event: { error?: { message?: string } }) =>
    options.onError(event.error?.message ?? 'Mapbox failed to load'),
  );
  // The map's own names, as the document asks (basemap-style.ts explains the three settings):
  // Mapbox styles load by URL, so their label layers are hidden after the style loads.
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
  // Every idle, not just the first: a later idle clears an error from a passing tile failure.
  map.on('idle', () => options.onReady());
  return {
    jumpTo: (view) =>
      map.jumpTo({
        center: [view.longitude, view.latitude],
        zoom: view.zoom,
        bearing: view.bearing,
        pitch: 0,
      }),
    resize: () => map.resize(),
    remove: () => map.remove(),
  };
}

/** Creates the street map in `container`, or null when it cannot draw (Mapbox without a token). */
export async function createTiledBasemap(
  container: HTMLElement,
  basemap: TiledBasemap,
  options: TiledBasemapOptions,
): Promise<BasemapHandle | null> {
  return basemap.kind === 'openfreemap'
    ? createMapLibre(container, basemap, options)
    : createMapbox(container, basemap, options);
}
