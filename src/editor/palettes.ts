// Color presets for the style panel: whole-poster palettes and route color sets. All original.
// A new route's own color comes from the data layer (pickRouteColor in src/data/palette.ts).

import { ROUTE_PALETTE } from '@/data/palette';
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
  {
    id: 'atlas',
    label: 'Atlas',
    palette: {
      paper: '#f3ead6',
      ink: '#3d2e1f',
      accent: '#9c4a2f',
      stopFill: '#fffaf0',
      stopStroke: '#3d2e1f',
    },
    mapColor: '#efe3c6',
  },
];

export interface RouteColorSet {
  id: string;
  label: string;
  colors: readonly HexColor[];
}

/** Route color sets. Routes take colors in order, cycling when there are more routes. */
export const ROUTE_COLOR_SETS: readonly RouteColorSet[] = [
  // The data layer's palette: the colors routes get when the feed has none (pickRouteColor).
  { id: 'vivid', label: 'Vivid', colors: ROUTE_PALETTE },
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
