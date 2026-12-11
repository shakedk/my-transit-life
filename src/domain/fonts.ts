// The fonts a poster may use: open fonts only (SIL Open Font License), self-hosted from the
// @fontsource packages (src/fonts/load-fonts.ts loads them), so the app needs no font CDN and
// builds offline. Never add a commercial font: the repo is public.

import { z } from 'zod';

export const FONT_IDS = [
  'inter',
  'space-grotesk',
  'archivo',
  'barlow',
  'barlow-condensed',
  'oswald',
  'bebas-neue',
  'ibm-plex-sans',
  'dm-sans',
  'overpass',
  'work-sans',
  'playfair-display',
] as const;
export const fontIdSchema = z.enum(FONT_IDS);
export type FontId = z.infer<typeof fontIdSchema>;

export interface FontInfo {
  /** Name shown in the font picker. */
  readonly label: string;
  /** CSS font-family value, with fallbacks. */
  readonly family: string;
  /** Weights loaded (a variable font loads its full range as [min, max]). */
  readonly weights: readonly number[];
}

const fallback = 'system-ui, sans-serif';
const serifFallback = "Georgia, 'Times New Roman', serif";

export const FONTS: Readonly<Record<FontId, FontInfo>> = {
  inter: { label: 'Inter', family: `'Inter Variable', ${fallback}`, weights: [100, 900] },
  'space-grotesk': {
    label: 'Space Grotesk',
    family: `'Space Grotesk Variable', ${fallback}`,
    weights: [300, 700],
  },
  archivo: { label: 'Archivo', family: `'Archivo Variable', ${fallback}`, weights: [100, 900] },
  barlow: { label: 'Barlow', family: `'Barlow', ${fallback}`, weights: [400, 700] },
  'barlow-condensed': {
    label: 'Barlow Condensed',
    family: `'Barlow Condensed', ${fallback}`,
    weights: [400, 700],
  },
  oswald: { label: 'Oswald', family: `'Oswald Variable', ${fallback}`, weights: [200, 700] },
  'bebas-neue': { label: 'Bebas Neue', family: `'Bebas Neue', ${fallback}`, weights: [400] },
  'ibm-plex-sans': {
    label: 'IBM Plex Sans',
    family: `'IBM Plex Sans Variable', ${fallback}`,
    weights: [100, 700],
  },
  'dm-sans': { label: 'DM Sans', family: `'DM Sans Variable', ${fallback}`, weights: [100, 1000] },
  overpass: { label: 'Overpass', family: `'Overpass Variable', ${fallback}`, weights: [100, 900] },
  'work-sans': {
    label: 'Work Sans',
    family: `'Work Sans Variable', ${fallback}`,
    weights: [100, 900],
  },
  'playfair-display': {
    label: 'Playfair Display',
    family: `'Playfair Display Variable', ${serifFallback}`,
    weights: [400, 900],
  },
};
