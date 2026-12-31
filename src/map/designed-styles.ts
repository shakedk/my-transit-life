// Our own street-map styles, built here as MapLibre style JSON on OpenFreeMap's vector tiles
// (the OpenMapTiles schema). They are made for posters: flat roads with no casings, no icons, no
// shields, no POIs, so they need no sprite. A few colors (MapColors) paint every layer.
//   ink        line art: dark hairline streets on white
//   atlas      an old atlas: cream land, sea green water, tan roads
//   blueprint  white-blue lines on deep blue
//   noir       dim gray streets on near black
//   tinted     the poster's own colors: paper land, ink streets, water toward the accent
//   water      only land and water, in the poster's colors: the city's shape, no streets
// The map's own names use the same source layers as OpenFreeMap's styles, so posterizeStyle
// (basemap-style.ts) keeps or drops them by the document's `labels` the same way.
// Pure: tested without a browser.

import type { DESIGNED_STYLES, Palette } from '@/domain/poster';
import type { StyleJson } from './basemap-style';
import { formatColor, mix, parseColor, type Rgba } from './color';

export type DesignedStyle = (typeof DESIGNED_STYLES)[number];

/** The colors a designed style paints with. */
export interface MapColors {
  land: string;
  water: string;
  park: string;
  building: string;
  roadMajor: string;
  roadMinor: string;
  rail: string;
  boundary: string;
  text: string;
  halo: string;
}

/** What each layer group draws (the `water` style draws only land and water). */
interface StyleRecipe {
  label: string;
  /** Colors for this palette (fixed styles ignore it). */
  colors: (palette: PaletteColors) => MapColors;
  streets: boolean;
  /** Road widths × this (line art is thinner). */
  roadScale: number;
}

export type PaletteColors = Pick<Palette, 'paper' | 'ink' | 'accent'>;

const FALLBACK: Rgba = { r: 244, g: 241, b: 234, a: 1 };
const rgba = (hex: string): Rgba => parseColor(hex) ?? FALLBACK;
/** `t` of the way from color `a` to color `b`. */
const blend = (a: string, b: string, t: number): string => formatColor(mix(rgba(a), rgba(b), t));

/** A plain water blue, mixed in when the accent is too close to the ink to read as water. */
const WATER_BLUE = '#7fa6bf';

function tintedColors({ paper, ink, accent }: PaletteColors): MapColors {
  const waterTint = accent.toLowerCase() === ink.toLowerCase() ? WATER_BLUE : accent;
  return {
    land: paper,
    water: blend(paper, waterTint, 0.34),
    park: blend(paper, ink, 0.05),
    building: blend(paper, ink, 0.06),
    roadMajor: blend(paper, ink, 0.24),
    roadMinor: blend(paper, ink, 0.13),
    rail: blend(paper, ink, 0.3),
    boundary: blend(paper, ink, 0.3),
    text: blend(paper, ink, 0.62),
    halo: paper,
  };
}

const fixed = (colors: MapColors) => () => colors;

/** The styles, in the order the style panel offers them. */
export const DESIGNED_INFO: Readonly<Record<DesignedStyle, StyleRecipe>> = {
  tinted: { label: 'Poster colors', colors: tintedColors, streets: true, roadScale: 1 },
  water: {
    label: 'Land and water',
    colors: (p) => ({ ...tintedColors(p), water: blend(p.paper, p.ink, 0.16) }),
    streets: false,
    roadScale: 1,
  },
  ink: {
    label: 'Line art',
    colors: fixed({
      land: '#fbfaf6',
      water: '#dfe5e8',
      park: '#f0f1ea',
      building: '#efede7',
      roadMajor: '#77776f',
      roadMinor: '#b4b4ae',
      rail: '#6d6d69',
      boundary: '#a4a49f',
      text: '#44443f',
      halo: '#fbfaf6',
    }),
    streets: true,
    roadScale: 0.5,
  },
  atlas: {
    label: 'Old atlas',
    colors: fixed({
      land: '#efe3c6',
      water: '#a8c5c1',
      park: '#d9dbb0',
      building: '#e5d4b0',
      roadMajor: '#caa77a',
      roadMinor: '#e0cfa9',
      rail: '#8c765a',
      boundary: '#a88a62',
      text: '#5a4630',
      halo: '#efe3c6',
    }),
    streets: true,
    roadScale: 1,
  },
  blueprint: {
    // Not "Blueprint": the palette of that name sits next to it in the Style step.
    label: 'Blue lines',
    colors: fixed({
      land: '#173f68',
      water: '#0f3053',
      park: '#1b4570',
      building: '#1e4a77',
      roadMajor: '#a6c6e6',
      roadMinor: '#4f7aa6',
      rail: '#86abd2',
      boundary: '#6d94bd',
      text: '#d6e6f6',
      halo: '#173f68',
    }),
    streets: true,
    roadScale: 0.8,
  },
  noir: {
    label: 'Noir',
    colors: fixed({
      land: '#141518',
      water: '#242830',
      park: '#191b1e',
      building: '#1c1e22',
      roadMajor: '#5f6268',
      roadMinor: '#35373c',
      rail: '#4c4f55',
      boundary: '#46494f',
      text: '#9c9fa5',
      halo: '#141518',
    }),
    streets: true,
    roadScale: 1,
  },
};

/** The colors a designed style uses with this palette. */
export function designedColors(style: DesignedStyle, palette: PaletteColors): MapColors {
  return DESIGNED_INFO[style].colors(palette);
}

/** True for the styles whose colors come from the palette (they redraw when it changes). */
export function followsPalette(style: DesignedStyle): boolean {
  return style === 'tinted' || style === 'water';
}

const SOURCE = 'openmaptiles';
const LINES = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const AREAS = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
const POINTS = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false];
const ROUND = { 'line-cap': 'round', 'line-join': 'round' };
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name']];
const REGULAR = ['Noto Sans Regular'];
const ITALIC = ['Noto Sans Italic'];

/** A line width that grows with the zoom, from `low` at z10 to `high` at z18 (× scale). */
function width(low: number, high: number, scale: number, from = 10): unknown[] {
  return ['interpolate', ['exponential', 1.5], ['zoom'], from, low * scale, 18, high * scale];
}

/** A road layer for some transportation classes (not tunnels: they sit under the city). */
function road(id: string, classes: string[], color: string, w: unknown[], minzoom: number) {
  return {
    id,
    type: 'line',
    source: SOURCE,
    'source-layer': 'transportation',
    minzoom,
    filter: [
      'all',
      LINES,
      ['match', ['get', 'class'], classes, true, false],
      ['!=', ['get', 'brunnel'], 'tunnel'],
    ],
    layout: ROUND,
    paint: { 'line-color': color, 'line-width': w },
  };
}

function streetLayers(c: MapColors, scale: number): StyleJson['layers'] {
  return [
    {
      id: 'building',
      type: 'fill',
      source: SOURCE,
      'source-layer': 'building',
      minzoom: 14,
      paint: { 'fill-color': c.building, 'fill-opacity': 0.8 },
    },
    road('road-minor', ['minor', 'service'], c.roadMinor, width(0.3, 7, scale, 12), 12),
    road(
      'road-major',
      ['primary', 'secondary', 'tertiary', 'trunk'],
      c.roadMajor,
      width(0.6, 12, scale),
      8,
    ),
    road('road-motorway', ['motorway'], c.roadMajor, width(0.9, 16, scale), 6),
    {
      id: 'rail',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      minzoom: 10,
      filter: [
        'all',
        LINES,
        ['match', ['get', 'class'], ['rail', 'transit'], true, false],
        ['!', ['has', 'service']],
        ['!=', ['get', 'brunnel'], 'tunnel'],
      ],
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': c.rail,
        'line-width': width(0.4, 2.5, scale),
        'line-dasharray': [3, 2],
      },
    },
    {
      id: 'boundary-country',
      type: 'line',
      source: SOURCE,
      'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      layout: ROUND,
      paint: { 'line-color': c.boundary, 'line-width': 1, 'line-dasharray': [4, 3] },
    },
  ];
}

function labelLayers(c: MapColors): StyleJson['layers'] {
  const text = { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.2 };
  return [
    {
      id: 'water-name',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'water_name',
      filter: POINTS,
      layout: { 'text-field': NAME, 'text-font': ITALIC, 'text-size': 11 },
      paint: text,
    },
    {
      id: 'place-district',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'place',
      minzoom: 11,
      filter: ['match', ['get', 'class'], ['suburb', 'quarter', 'neighbourhood'], true, false],
      layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': 10 },
      paint: text,
    },
    {
      id: 'place-town',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'place',
      minzoom: 6,
      filter: ['match', ['get', 'class'], ['town', 'village'], true, false],
      layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': 11 },
      paint: text,
    },
    {
      id: 'place-city',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'place',
      minzoom: 3,
      filter: ['==', ['get', 'class'], 'city'],
      layout: { 'text-field': NAME, 'text-font': REGULAR, 'text-size': 14 },
      paint: text,
    },
  ];
}

/** The style JSON for one of our styles (before posterizeStyle drops names by `labels`). */
export function designedStyle(style: DesignedStyle, palette: PaletteColors): StyleJson {
  const recipe = DESIGNED_INFO[style];
  const c = recipe.colors(palette);
  return {
    version: 8,
    name: `transit-life-${style}`,
    sources: { [SOURCE]: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': c.land } },
      ...(recipe.streets
        ? [
            {
              id: 'park',
              type: 'fill',
              source: SOURCE,
              'source-layer': 'park',
              filter: AREAS,
              paint: { 'fill-color': c.park },
            },
            {
              id: 'landcover-green',
              type: 'fill',
              source: SOURCE,
              'source-layer': 'landcover',
              filter: ['all', AREAS, ['match', ['get', 'class'], ['wood', 'grass'], true, false]],
              paint: { 'fill-color': c.park },
            },
          ]
        : []),
      {
        id: 'water',
        type: 'fill',
        source: SOURCE,
        'source-layer': 'water',
        filter: ['all', AREAS, ['!=', ['get', 'brunnel'], 'tunnel']],
        paint: { 'fill-color': c.water },
      },
      {
        id: 'waterway',
        type: 'line',
        source: SOURCE,
        'source-layer': 'waterway',
        filter: ['all', LINES, ['!=', ['get', 'brunnel'], 'tunnel']],
        layout: ROUND,
        paint: { 'line-color': c.water, 'line-width': width(0.6, 6, 1) },
      },
      ...(recipe.streets ? streetLayers(c, recipe.roadScale) : []),
      ...labelLayers(c),
    ],
  };
}
