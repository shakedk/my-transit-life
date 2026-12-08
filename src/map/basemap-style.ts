// Turns a street-map style (OpenFreeMap / OpenMapTiles schema) into a poster background: it drops
// the clutter a poster does not want (shop and POI icons, road shields, house numbers, one-way
// arrows, 3D buildings, road names) and can tone the colors down so the routes stand out:
//   natural — the style's own colors
//   muted   — mostly desaturated and a little lighter
//   faded   — gray, washed toward the poster's paper color, like a print under the lines
// Pure: it maps one style JSON to another, so it is tested without a browser. MapLibre applies it
// through its `transformStyle` option.

import { desaturate, formatColor, mix, parseColor, type Rgba } from './color';

export const BASEMAP_TONES = ['natural', 'muted', 'faded'] as const;
export type BasemapTone = (typeof BASEMAP_TONES)[number];

export interface PosterStyleOptions {
  tone: BasemapTone;
  /** `places`: keep place and water names; `none`: no basemap labels at all. */
  labels: 'places' | 'none';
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

/** True when the layer is clutter for a poster (or a label, with `labels: 'none'`). */
export function isClutter(layer: StyleLayer, labels: PosterStyleOptions['labels']): boolean {
  if (layer.type === 'fill-extrusion') return true;
  const id = layer.id.toLowerCase();
  if (/shield|one_?way|oneway/.test(id)) return true;
  if (layer.type !== 'symbol') return false;
  if (labels === 'none') return true;
  return CLUTTER_SOURCE_LAYERS.has(layer['source-layer'] ?? '');
}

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

/** How strongly the map's own place names show, per tone. */
const TEXT_OPACITY: Readonly<Record<BasemapTone, number>> = {
  natural: 0.85,
  muted: 0.7,
  faded: 0.5,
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
    // The map's own place names step back behind the poster's stop labels.
    if (layer.type === 'symbol') paint['text-opacity'] = TEXT_OPACITY[options.tone];
    layers.push(layer.paint || layer.type === 'symbol' ? { ...layer, paint } : layer);
  }
  return { ...style, layers };
}

/** The style's background color (its `background` layer), if it is a plain color. */
export function styleBackground(style: StyleJson): string | null {
  const background = style.layers.find((layer) => layer.type === 'background');
  const color = background?.paint?.['background-color'];
  return typeof color === 'string' && parseColor(color) ? color : null;
}
