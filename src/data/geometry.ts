// The little geometry the browser side needs: distances (to merge a station's platforms) and
// the longest line of a route (the one the poster draws). The heavy lifting (cleaning shapes,
// sorting stops along them) happens once on the server or at sample build time (src/server/geo).

import type { LonLat } from '@/domain/geo';

const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

/** Great-circle distance in metres (haversine). */
export function distanceMeters(a: LonLat, b: LonLat): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLon = (b[0] - a[0]) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A line's length in metres. */
export function lineLengthMeters(line: readonly LonLat[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distanceMeters(line[i - 1]!, line[i]!);
  return total;
}

/**
 * The longest of `lines` (the first one on a tie), or undefined for none. transit-braid takes one
 * LineString per route: a route's longest part is its main path, where the parts are both
 * directions and short variants (braid report, section 5).
 */
export function longestLine<T extends readonly LonLat[]>(lines: readonly T[]): T | undefined {
  let best: T | undefined;
  let bestLength = -1;
  for (const line of lines) {
    const length = lineLengthMeters(line);
    if (length > bestLength) {
      best = line;
      bestLength = length;
    }
  }
  return best;
}
