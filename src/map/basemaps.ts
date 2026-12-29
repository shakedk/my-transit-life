// The map backgrounds: the choices the style panel offers (agent C) and per-background facts the
// renderer needs (style URL, tone, the color behind the routes, the credit line). Two kinds
// (src/domain/poster.ts):
//   plain        a solid color, deck.gl only, no tiles (tests and offline)
//   openfreemap  MapLibre GL + OpenFreeMap vector tiles, keyless (OpenStreetMap data)

import { DEFAULT_BASEMAP_LABELS, OPENFREEMAP_STYLES, type Basemap } from '@/domain/poster';
import { toneColor, type BasemapLabels, type BasemapTone } from './basemap-style';
import { formatColor, parseColor } from './color';

export interface BasemapChoice {
  /** Shown in the style panel. */
  label: string;
  basemap: Basemap;
}

export type OpenFreeMapStyle = (typeof OPENFREEMAP_STYLES)[number];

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

/** The tile background for a style: tiles draw over the style's own background color. */
function openFreeMapBasemap(style: OpenFreeMapStyle): Basemap {
  return { kind: 'openfreemap', style, fallbackColor: OPENFREEMAP_INFO[style].background };
}

/**
 * Background choices: two plain colors and the curated OpenFreeMap styles. The editor may offer
 * its own plain colors too (any #rrggbb).
 */
export function basemapChoices(): BasemapChoice[] {
  const choices: BasemapChoice[] = [
    { label: 'Plain paper', basemap: plainBasemap('#e9e5dc') },
    { label: 'Plain night', basemap: plainBasemap('#1c2230') },
  ];
  for (const style of OPENFREEMAP_STYLES) {
    const info = OPENFREEMAP_INFO[style];
    if (info.curated) choices.push({ label: info.label, basemap: openFreeMapBasemap(style) });
  }
  return choices;
}

/** The style URL OpenFreeMap serves (CSP connect-src allows tiles.openfreemap.org). */
export function openFreeMapStyleUrl(style: OpenFreeMapStyle): string {
  return `https://tiles.openfreemap.org/styles/${style}`;
}

/** The tone a basemap is drawn in: the document's, else the style's default. */
export function basemapTone(basemap: Basemap): BasemapTone {
  if (basemap.kind !== 'openfreemap') return 'natural';
  return basemap.tone ?? OPENFREEMAP_INFO[basemap.style].tone;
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
export function basemapBackground(basemap: Basemap, paper: string): string {
  if (basemap.kind === 'plain') return basemap.color;
  const info = OPENFREEMAP_INFO[basemap.style];
  const change = toneColor(
    basemapTone(basemap),
    parseColor(paper) ?? { r: 244, g: 241, b: 234, a: 1 },
  );
  const bg = parseColor(info.background);
  return bg && change ? formatColor(change(bg)) : info.background;
}

/** The map credit the poster must print, or null for a plain background. */
export function basemapAttribution(basemap: Basemap): string | null {
  if (basemap.kind === 'openfreemap') return OPENFREEMAP_ATTRIBUTION;
  return null;
}
