// Color presets for the style panel: whole-poster palettes and route color sets. All original.

import type { HexColor } from '@/domain/geo';
import { DEFAULT_PALETTE, type Palette } from '@/domain/poster';

export interface PalettePreset {
  id: string;
  label: string;
  palette: Palette;
  /** The plain background that suits it (used when the poster's background is `plain`). */
  mapColor: HexColor;
}

export const PALETTE_PRESETS: readonly PalettePreset[] = [
  { id: 'paper', label: 'Paper', palette: DEFAULT_PALETTE, mapColor: '#e9e5dc' },
  {
    id: 'chalk',
    label: 'Chalk',
    palette: {
      paper: '#ffffff',
      ink: '#202124',
      accent: '#d93025',
      stopFill: '#ffffff',
      stopStroke: '#202124',
    },
    mapColor: '#f1f1ef',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    palette: {
      paper: '#15171c',
      ink: '#f3efe6',
      accent: '#e7b04b',
      stopFill: '#15171c',
      stopStroke: '#f3efe6',
    },
    mapColor: '#22252c',
  },
  {
    id: 'blueprint',
    label: 'Blueprint',
    palette: {
      paper: '#123a63',
      ink: '#eaf2fb',
      accent: '#9cc9f5',
      stopFill: '#123a63',
      stopStroke: '#eaf2fb',
    },
    mapColor: '#1a4876',
  },
  {
    id: 'sage',
    label: 'Sage',
    palette: {
      paper: '#e8ede4',
      ink: '#24331f',
      accent: '#4d7a3c',
      stopFill: '#ffffff',
      stopStroke: '#24331f',
    },
    mapColor: '#dbe3d5',
  },
  {
    id: 'terracotta',
    label: 'Terracotta',
    palette: {
      paper: '#f6e9dc',
      ink: '#3b1f14',
      accent: '#c4553a',
      stopFill: '#fffaf4',
      stopStroke: '#3b1f14',
    },
    mapColor: '#efdccb',
  },
];

export interface RouteColorSet {
  id: string;
  label: string;
  colors: readonly HexColor[];
}

/** Route color sets. Routes take colors in order, cycling when there are more routes. */
export const ROUTE_COLOR_SETS: readonly RouteColorSet[] = [
  {
    id: 'vivid',
    label: 'Vivid',
    colors: [
      '#e4002b',
      '#0072ce',
      '#00a651',
      '#ff8200',
      '#7b2d8e',
      '#00a3ad',
      '#f2a900',
      '#d6457f',
      '#6d4c2f',
      '#7a9a01',
      '#1d428a',
      '#8a8d8f',
    ],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    colors: ['#e88a8a', '#7fb3e0', '#8fcf9f', '#f2b880', '#b79ad6', '#80cfcf', '#ead27a'],
  },
  {
    id: 'earth',
    label: 'Earth',
    colors: ['#b5523b', '#3d6b8c', '#6b8f3c', '#d19a2e', '#7d4e6d', '#3f8a7e', '#8c6d46'],
  },
  {
    id: 'mono',
    label: 'One ink',
    colors: ['#1d1d1b'],
  },
];

/** The default colors for routes the feed gives no color. */
export const DEFAULT_ROUTE_COLORS: readonly HexColor[] = ROUTE_COLOR_SETS[0]?.colors ?? [];

/** The first default color not used yet (cycling when all are used). */
export function nextRouteColor(used: readonly HexColor[]): HexColor {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  const free = DEFAULT_ROUTE_COLORS.find((c) => !taken.has(c.toLowerCase()));
  return free ?? DEFAULT_ROUTE_COLORS[used.length % DEFAULT_ROUTE_COLORS.length] ?? '#1d1d1b';
}

/** Black or white, whichever reads better on `background` (WCAG relative luminance). */
export function readableOn(background: HexColor): '#000000' | '#ffffff' {
  const channel = (i: number): number => {
    const v = Number.parseInt(background.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
  return luminance > 0.179 ? '#000000' : '#ffffff';
}
