// Looks: one click sets the poster's palette, map and fonts together, so a person who is not a
// designer gets a poster that fits. Each look names a palette preset (palettes.ts), a map (one of
// our styles, an OpenFreeMap style, or a plain background in the paper's color) and two fonts.
// A look keeps the lines' colors: they are the real colors of the lines people ride. After a
// look, every control in the Style step still changes one thing. All original.

import type { PosterFonts } from '@/domain/poster';
import type { BasemapStyle } from '@/map/basemaps';
import { PALETTE_PRESETS, type PalettePreset } from './palettes';

export interface Look {
  id: string;
  label: string;
  /** A palette preset's id. */
  palette: string;
  /** A street-map style, or `plain`: a plain background in the palette's paper color. */
  map: BasemapStyle | 'plain';
  fonts: PosterFonts;
}

/** The looks, in the order the Style step offers them. */
export const LOOKS: readonly Look[] = [
  {
    id: 'paper',
    label: 'Paper',
    palette: 'paper',
    map: 'tinted',
    fonts: { title: 'bebas-neue', body: 'inter' },
  },
  {
    id: 'gallery',
    label: 'Gallery',
    palette: 'chalk',
    map: 'ink',
    fonts: { title: 'archivo', body: 'inter' },
  },
  {
    id: 'night',
    label: 'Night',
    palette: 'midnight',
    map: 'noir',
    fonts: { title: 'oswald', body: 'ibm-plex-sans' },
  },
  {
    id: 'drafting',
    label: 'Drafting table',
    palette: 'blueprint',
    map: 'blueprint',
    fonts: { title: 'barlow-condensed', body: 'barlow' },
  },
  {
    id: 'atlas',
    label: 'Atlas',
    palette: 'atlas',
    map: 'atlas',
    fonts: { title: 'playfair-display', body: 'work-sans' },
  },
  {
    id: 'garden',
    label: 'Garden',
    palette: 'sage',
    map: 'tinted',
    fonts: { title: 'dm-sans', body: 'dm-sans' },
  },
  {
    id: 'coast',
    label: 'Coast',
    palette: 'terracotta',
    map: 'water',
    fonts: { title: 'space-grotesk', body: 'inter' },
  },
  {
    id: 'lines-only',
    label: 'Lines only',
    palette: 'chalk',
    map: 'plain',
    fonts: { title: 'bebas-neue', body: 'inter' },
  },
];

/** The palette preset a look uses. Every look names one that exists (looks.test.ts). */
export function lookPalette(look: Look): PalettePreset {
  const preset = PALETTE_PRESETS.find((p) => p.id === look.palette);
  if (!preset) throw new Error(`Look ${look.id}: no palette preset ${look.palette}`);
  return preset;
}
