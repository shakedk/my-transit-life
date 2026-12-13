// The colors the editor gives routes, and the badges its route list shows. A route keeps its
// feed's color; one without gets a palette color that is not taken and not too close to a color
// already on the poster (an auto red beside BVG's own U2 red read as one line). The list shows
// the color a route really has on the poster, and no made-up color for one not added yet.

import { paletteColor, readableTextColor, ROUTE_PALETTE, routeBadgeColors } from '@/data/palette';
import type { HexColor } from '@/domain/geo';
import type { RouteSummary } from '@/domain/network';
import type { PosterRoute } from '@/domain/poster';

/** Below this distance (CIE76 ΔE) two line colors read as the same on a poster. */
export const MIN_ROUTE_COLOR_DISTANCE = 20;

/** One sRGB channel of `#rrggbb` (at `offset`), linear. */
function linear(color: string, offset: number): number {
  const c = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
  return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** CIE Lab's companding of a relative X, Y or Z. */
const labF = (t: number): number =>
  t > 216 / 24_389 ? Math.cbrt(t) : (t * 24_389) / 27 / 116 + 16 / 116;

/** `#rrggbb` in CIE Lab (D65). */
function lab(color: string): [number, number, number] {
  const [r, g, b] = [linear(color, 1), linear(color, 3), linear(color, 5)];
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.950_47;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.088_83;
  const [fx, fy, fz] = [labF(x), labF(y), labF(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** How different two colors look (CIE76 ΔE: about 2.3 is just noticeable). */
export function colorDistance(a: string, b: string): number {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/**
 * The color to draw `route` in: the feed's color; else the first palette color that is neither
 * taken nor close to a taken one (`taken`: the poster's route colors); else the first one not
 * taken; else the palette again from the start.
 */
export function autoRouteColor(route: RouteSummary, taken: readonly string[]): HexColor {
  if (route.color) return route.color;
  const used = taken.map((c) => c.toUpperCase());
  const distinct = ROUTE_PALETTE.find((c) =>
    used.every((u) => colorDistance(c, u) >= MIN_ROUTE_COLOR_DISTANCE),
  );
  return distinct ?? ROUTE_PALETTE.find((c) => !used.includes(c)) ?? paletteColor(taken.length);
}

/**
 * The badge colors a network's route shows in the route list: its color on the poster when it
 * is there, else the feed's colors, else null (it gets a color when added).
 */
export function listBadgeColors(
  route: RouteSummary,
  onPoster: PosterRoute | undefined,
): { background: HexColor; text: HexColor } | null {
  if (onPoster) return { background: onPoster.color, text: readableTextColor(onPoster.color) };
  return route.color ? routeBadgeColors(route, 0) : null;
}
