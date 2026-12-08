// Route colors. Most feeds send no route color (BVG buses and trams, all of London), so routes
// without one get a color from a palette; each badge gets a text color it is readable on.

import type { HexColor } from '@/domain/geo';
import type { RouteSummary } from '@/domain/network';

/**
 * Twelve distinct, saturated colors in the spirit of transit maps. Each stays visible on the
 * light poster paper and street backgrounds, and on the dark ones.
 */
export const ROUTE_PALETTE: readonly HexColor[] = [
  '#E4002B', // red
  '#0072CE', // blue
  '#00A651', // green
  '#F28C00', // orange
  '#7B3F98', // purple
  '#00A3AD', // teal
  '#D6006F', // magenta
  '#8B5A2B', // brown
  '#1B365D', // navy
  '#8DC63F', // lime
  '#A6192E', // burgundy
  '#F2C500', // yellow
];

/** Text colors for badges: white, or the poster's default ink. */
const LIGHT_TEXT: HexColor = '#FFFFFF';
const DARK_TEXT: HexColor = '#1D1D1B';

/** WCAG relative luminance of `#rrggbb`. */
export function relativeLuminance(color: HexColor): number {
  const channel = (offset: number) => {
    const c = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
    return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two colors, from 1 to 21. */
export function contrastRatio(a: HexColor, b: HexColor): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].toSorted((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** White or dark text, whichever reads better on `background`. */
export function readableTextColor(background: HexColor): HexColor {
  return contrastRatio(background, LIGHT_TEXT) >= contrastRatio(background, DARK_TEXT)
    ? LIGHT_TEXT
    : DARK_TEXT;
}

/** The palette color for the n-th route (wraps around). */
export function paletteColor(index: number): HexColor {
  const n = ROUTE_PALETTE.length;
  return ROUTE_PALETTE[((Math.trunc(index) % n) + n) % n]!;
}

/**
 * The color to draw `route` in: the feed's color, else the first palette color not yet `taken`
 * by the poster's other routes (any case), else the palette again from the start.
 */
export function pickRouteColor(route: RouteSummary, taken: readonly string[]): HexColor {
  if (route.color) return route.color;
  const used = new Set(taken.map((c) => c.toUpperCase()));
  return ROUTE_PALETTE.find((c) => !used.has(c)) ?? paletteColor(taken.length);
}

/**
 * A route badge's colors (pickers, legends): the feed's colors when it has them, else palette
 * color number `index`. The text color is the feed's when it is readable (contrast at least
 * 3:1, large-text level), else computed.
 */
export function routeBadgeColors(
  route: RouteSummary,
  index: number,
): { background: HexColor; text: HexColor } {
  const background = route.color ?? paletteColor(index);
  const text =
    route.color && route.textColor && contrastRatio(background, route.textColor) >= 3
      ? route.textColor
      : readableTextColor(background);
  return { background, text };
}
