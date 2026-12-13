// Turns a street-map style (OpenFreeMap / OpenMapTiles schema) into a poster background: it drops
// the clutter a poster does not want (shop and POI icons, road shields, house numbers, one-way
// arrows, 3D buildings, road names) and can tone the colors down so the routes stand out:
//   natural — the style's own colors
//   muted   — mostly desaturated and a little lighter
//   faded   — gray, washed toward the poster's paper color, like a print under the lines
// The map's own names are kept as the document asks (`labels`):
//   none    — no names at all
//   minimal — district (suburb) and water names only, small, spaced capitals, quiet
//   all     — every place and water name, at reduced opacity
// The map is drawn under deck.gl's canvas, so any name that stays is always under the routes.
// Pure: it maps one style JSON to another, so it is tested without a browser. MapLibre applies it
// through its `transformStyle` option.

import { BASEMAP_LABELS, BASEMAP_TONES } from '@/domain/poster';
import { desaturate, formatColor, mix, parseColor, type Rgba } from './color';

export { BASEMAP_LABELS, BASEMAP_TONES };
export type BasemapTone = (typeof BASEMAP_TONES)[number];
export type BasemapLabels = (typeof BASEMAP_LABELS)[number];

export interface PosterStyleOptions {
  tone: BasemapTone;
  /** Which of the map's own names stay (see the top of the file). */
  labels: BasemapLabels;
  /** The color a faded map washes toward (the poster's paper). */
  paper: string;
}

/** The parts of a MapLibre style layer we look at; everything else passes through. */
interface StyleLayer {
  id: string;
  type: string;
  'source-layer'?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StyleJson {
  layers: StyleLayer[];
  [key: string]: unknown;
}

/** Source layers whose symbols never belong on a poster. */
const CLUTTER_SOURCE_LAYERS = new Set([
  'poi',
  'housenumber',
  'aerodrome_label',
  'transportation_name',
  'mountain_peak',
]);

/** Source layers of water names (lakes, seas, rivers). */
const WATER_SOURCE_LAYERS = new Set(['water_name', 'waterway']);

/** True when the layer is clutter for a poster (or a label the `labels` setting leaves out). */
export function isClutter(layer: StyleLayer, labels: PosterStyleOptions['labels']): boolean {
  if (layer.type === 'fill-extrusion') return true;
  const id = layer.id.toLowerCase();
  if (/shield|one_?way|oneway/.test(id)) return true;
  if (layer.type !== 'symbol') return false;
  if (labels === 'none') return true;
  const source = layer['source-layer'] ?? '';
  if (CLUTTER_SOURCE_LAYERS.has(source)) return true;
  if (labels === 'all') return false;
  // minimal: water names, and place layers that may hold districts (filtered below).
  if (WATER_SOURCE_LAYERS.has(source)) return false;
  return source !== 'place' || !isExpressionFilter(layer['filter']);
}

const LEGACY_OPS = new Set(['==', '!=', '<', '>', '<=', '>=', 'in', '!in', 'has', '!has']);

/**
 * True when a layer filter is written as an expression (["==", ["get", "class"], "city"]), not
 * in the legacy syntax (["==", "class", "city"]): only an expression can be wrapped in another.
 * A missing filter counts as one (nothing to combine with).
 */
export function isExpressionFilter(filter: unknown): boolean {
  if (filter === undefined) return true;
  if (!Array.isArray(filter) || filter.length === 0) return false;
  const [op, ...args] = filter as unknown[];
  if (op === 'all' || op === 'any' || op === 'none') return args.every(isExpressionFilter);
  if (typeof op === 'string' && LEGACY_OPS.has(op)) return typeof args[0] !== 'string';
  return typeof op === 'string';
}

/** Only districts: the filter the minimal setting adds to place layers. */
const SUBURBS_ONLY = ['==', ['get', 'class'], 'suburb'];

/** The color change for a tone, or null for `natural`. */
export function toneColor(tone: BasemapTone, paper: Rgba): ((c: Rgba) => Rgba) | null {
  if (tone === 'natural') return null;
  if (tone === 'muted') {
    const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
    return (c) => ({ ...mix(desaturate(c, 0.7), { ...white, a: c.a }, 0.18), a: c.a });
  }
  return (c) => ({ ...mix(desaturate(c, 1), { ...paper, a: c.a }, 0.62), a: c.a });
}

/** Applies `change` to every color string inside a paint value (plain, expression or stops). */
function mapColors(value: unknown, change: (c: Rgba) => Rgba): unknown {
  if (typeof value === 'string') {
    const color = parseColor(value);
    return color ? formatColor(change(color)) : value;
  }
  if (Array.isArray(value)) return value.map((v: unknown) => mapColors(v, change));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = mapColors(v, change);
    return out;
  }
  return value;
}

/** How strongly the map's own names show, per tone (`all`), and quieter still for `minimal`. */
const TEXT_OPACITY: Readonly<Record<BasemapTone, number>> = {
  natural: 0.85,
  muted: 0.7,
  faded: 0.5,
};
const MINIMAL_TEXT_OPACITY: Readonly<Record<BasemapTone, number>> = {
  natural: 0.5,
  muted: 0.45,
  faded: 0.4,
};

/** Turns a street style into a poster background (see the top of the file). */
export function posterizeStyle<T extends StyleJson>(style: T, options: PosterStyleOptions): T {
  const paper = parseColor(options.paper) ?? { r: 244, g: 241, b: 234, a: 1 };
  const change = toneColor(options.tone, paper);
  const layers: StyleLayer[] = [];
  for (const layer of style.layers) {
    if (isClutter(layer, options.labels)) continue;
    const paint: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(layer.paint ?? {})) {
      paint[key] = change && key.endsWith('-color') ? mapColors(value, change) : value;
    }
    if (change && layer.type === 'raster') {
      paint['raster-saturation'] = options.tone === 'faded' ? -1 : -0.7;
      paint['raster-opacity'] = options.tone === 'faded' ? 0.35 : 0.7;
    }
    if (layer.type !== 'symbol') {
      layers.push(layer.paint ? { ...layer, paint } : layer);
      continue;
    }
    // The map's own names step back behind the poster's stop labels.
    const minimal = options.labels === 'minimal';
    paint['text-opacity'] = (minimal ? MINIMAL_TEXT_OPACITY : TEXT_OPACITY)[options.tone];
    if (!minimal) {
      layers.push({ ...layer, paint });
      continue;
    }
    const place = layer['source-layer'] === 'place';
    layers.push({
      ...layer,
      paint,
      // Districts in small spaced capitals, like a printed city map's.
      ...(place
        ? {
            filter:
              layer['filter'] === undefined ? SUBURBS_ONLY : ['all', layer['filter'], SUBURBS_ONLY],
            layout: {
              ...layer.layout,
              'text-transform': 'uppercase',
              'text-letter-spacing': 0.16,
              'text-size': 9,
            },
          }
        : {}),
    });
  }
  return { ...style, layers };
}

/** The style's background color (its `background` layer), if it is a plain color. */
export function styleBackground(style: StyleJson): string | null {
  const background = style.layers.find((layer) => layer.type === 'background');
  const color = background?.paint?.['background-color'];
  return typeof color === 'string' && parseColor(color) ? color : null;
}
