// The map backgrounds: the choices the style panel offers (agent C) and per-background facts the
// renderer needs (style, tone, the color behind the routes, the credit line). Two kinds
// (src/domain/poster.ts):
//   plain        a solid color, deck.gl only, no tiles (tests and offline)
//   openfreemap  MapLibre GL + OpenFreeMap vector tiles, keyless (OpenStreetMap data): one of
//                OpenFreeMap's styles (by URL) or one of ours (designed-styles.ts, built here)

import {
  DEFAULT_BASEMAP_LABELS,
  DESIGNED_STYLES,
  OPENFREEMAP_STYLES,
  type BASEMAP_STYLES,
  type Basemap,
} from '@/domain/poster';
import {
  posterizeStyle,
  toneColor,
  type BasemapLabels,
  type BasemapTone,
  type StyleJson,
} from './basemap-style';
import type { StyleSpecification } from 'maplibre-gl';
import { formatColor, parseColor } from './color';
import {
  DESIGNED_INFO,
  designedColors,
  designedStyle,
  followsPalette,
  type DesignedStyle,
  type PaletteColors,
} from './designed-styles';

export interface BasemapChoice {
  /** Shown in the style panel. */
  label: string;
  basemap: Basemap;
}

export type OpenFreeMapStyle = (typeof OPENFREEMAP_STYLES)[number];
export type BasemapStyle = (typeof BASEMAP_STYLES)[number];
export type TiledBasemap = Extract<Basemap, { kind: 'openfreemap' }>;

/** True for our own styles (built in the app), false for OpenFreeMap's (loaded by URL). */
export function isDesignedStyle(style: BasemapStyle): style is DesignedStyle {
  return (DESIGNED_STYLES as readonly string[]).includes(style);
}

export interface OpenFreeMapStyleInfo {
  /** Name in the style panel. */
  label: string;
  /** How the poster draws it by default (basemap-style.ts); the document's `tone` overrides it. */
  tone: BasemapTone;
  /** The style's own background color (its `background` layer), before the tone. */
  background: string;
  /** Offered in the style panel. The others still draw when a document uses them. */
  curated: boolean;
}

/** OpenFreeMap styles as the poster draws them (backgrounds read from the styles, 2026-12-08). */
export const OPENFREEMAP_INFO: Readonly<Record<OpenFreeMapStyle, OpenFreeMapStyleInfo>> = {
  positron: { label: 'Light gray streets', tone: 'natural', background: '#f2f3f0', curated: true },
  liberty: { label: 'Muted streets', tone: 'muted', background: '#f8f4f0', curated: true },
  bright: { label: 'Faded print', tone: 'faded', background: '#f8f4f0', curated: true },
  dark: { label: 'Dark streets', tone: 'natural', background: '#0c0c0c', curated: true },
  fiord: { label: 'Night blue streets', tone: 'natural', background: '#45516e', curated: false },
};

/** The credit OpenFreeMap's tiles require (from its TileJSON). */
export const OPENFREEMAP_ATTRIBUTION =
  'OpenFreeMap © OpenMapTiles · Data © OpenStreetMap contributors';

/** A plain background in a color. */
export function plainBasemap(color: string): Basemap {
  return { kind: 'plain', color };
}

/** The palette the choices assume when none is given (the default poster's). */
const DEFAULT_COLORS: PaletteColors = { paper: '#f4f1ea', ink: '#1d1d1b', accent: '#1d1d1b' };

/** A style's own background color (its land), before the tone. */
export function styleLandColor(style: BasemapStyle, palette: PaletteColors): string {
  return isDesignedStyle(style)
    ? designedColors(style, palette).land
    : OPENFREEMAP_INFO[style].background;
}

/** The tile background for a style: tiles draw over the style's own background color. */
export function tiledBasemap(
  style: BasemapStyle,
  palette: PaletteColors = DEFAULT_COLORS,
): TiledBasemap {
  return { kind: 'openfreemap', style, fallbackColor: styleLandColor(style, palette) };
}

/**
 * Background choices: two plain colors, our styles, then the curated OpenFreeMap styles. The
 * editor may offer its own plain colors too (any #rrggbb). Styles that follow the palette get
 * their fallback color from `palette`.
 */
export function basemapChoices(palette: PaletteColors = DEFAULT_COLORS): BasemapChoice[] {
  const choices: BasemapChoice[] = [
    { label: 'Plain paper', basemap: plainBasemap('#e9e5dc') },
    { label: 'Plain night', basemap: plainBasemap('#1c2230') },
  ];
  for (const style of DESIGNED_STYLES)
    choices.push({ label: DESIGNED_INFO[style].label, basemap: tiledBasemap(style, palette) });
  for (const style of OPENFREEMAP_STYLES) {
    const info = OPENFREEMAP_INFO[style];
    if (info.curated) choices.push({ label: info.label, basemap: tiledBasemap(style, palette) });
  }
  return choices;
}

/**
 * What MapLibre loads for a street map: OpenFreeMap's style URL or our style JSON, and the
 * change that makes either a poster background (posterizeStyle: tone and names).
 */
export function basemapStyleSource(
  basemap: TiledBasemap,
  palette: PaletteColors,
): { style: string | StyleJson; transform: <T extends StyleJson>(style: T) => T } {
  const tone = basemapTone(basemap);
  const labels = basemapLabels(basemap);
  const transform = <T extends StyleJson>(style: T): T =>
    posterizeStyle(style, { tone, labels, paper: palette.paper });
  const style = isDesignedStyle(basemap.style)
    ? designedStyle(basemap.style, palette)
    : openFreeMapStyleUrl(basemap.style);
  return { style, transform };
}

/** True when the value has what MapLibre needs of a style: version 8, sources and layers. */
function isStyleSpecification(value: unknown): value is StyleSpecification {
  if (typeof value !== 'object' || value === null) return false;
  const v: Record<string, unknown> = { ...value };
  return (
    v['version'] === 8 &&
    typeof v['sources'] === 'object' &&
    v['sources'] !== null &&
    Array.isArray(v['layers'])
  );
}

/**
 * Our style JSON as MapLibre's style type. StyleJson keeps only the fields we read; designedStyle
 * builds the rest in MapLibre's format (the browser tests draw it).
 */
export function toMapLibreStyle(style: string | StyleJson): string | StyleSpecification {
  if (typeof style === 'string' || isStyleSpecification(style)) return style;
  throw new Error('Not a MapLibre style: it needs version 8, sources and layers.');
}

/**
 * A key that changes exactly when the street map must be built again: the style, tone, names,
 * and the palette colors the map uses (a faded tone washes toward the paper; some of our styles
 * take all their colors from the palette). Null for a plain background.
 */
export function basemapStyleKey(basemap: Basemap, palette: PaletteColors): string | null {
  if (basemap.kind !== 'openfreemap') return null;
  const tone = basemapTone(basemap);
  const colors =
    isDesignedStyle(basemap.style) && followsPalette(basemap.style)
      ? `${palette.paper}:${palette.ink}:${palette.accent}`
      : tone === 'faded'
        ? palette.paper
        : '';
  return `ofm:${basemap.style}:${tone}:${basemapLabels(basemap)}:${colors}`;
}

/** The style URL OpenFreeMap serves (CSP connect-src allows tiles.openfreemap.org). */
function openFreeMapStyleUrl(style: OpenFreeMapStyle): string {
  return `https://tiles.openfreemap.org/styles/${style}`;
}

/** The tone a basemap is drawn in: the document's, else the style's default. */
export function basemapTone(basemap: Basemap): BasemapTone {
  if (basemap.kind !== 'openfreemap') return 'natural';
  if (basemap.tone) return basemap.tone;
  return isDesignedStyle(basemap.style) ? 'natural' : OPENFREEMAP_INFO[basemap.style].tone;
}

/** Which of a street map's own names show (none for a plain background). */
export function basemapLabels(basemap: Basemap): BasemapLabels {
  if (basemap.kind === 'plain') return 'none';
  return basemap.labels ?? DEFAULT_BASEMAP_LABELS;
}

/**
 * The color right behind the routes: the plain color, or the tiled style's background after its
 * tone. Labels use it for their halo and to pick a readable ink.
 */
export function basemapBackground(basemap: Basemap, palette: PaletteColors): string {
  if (basemap.kind === 'plain') return basemap.color;
  const background = styleLandColor(basemap.style, palette);
  const change = toneColor(
    basemapTone(basemap),
    parseColor(palette.paper) ?? { r: 244, g: 241, b: 234, a: 1 },
  );
  const bg = parseColor(background);
  return bg && change ? formatColor(change(bg)) : background;
}

/** The map credit the poster must print, or null for a plain background. */
export function basemapAttribution(basemap: Basemap): string | null {
  if (basemap.kind === 'openfreemap') return OPENFREEMAP_ATTRIBUTION;
  return null;
}
