// The little geometry the browser side needs: distances (to merge a station's platforms, and to
// find stops off the drawn line) and the longest line of a route (the one the poster draws). The
// heavy lifting (cleaning shapes, sorting stops along them) happens once on the server or at
// sample build time (src/server/geo).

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
 * The shortest distance in metres from `point` to `line` (to any of its segments), or Infinity
 * for an empty line. Projects onto a flat plane around `point`: exact enough within a city.
 */
export function distanceToLineMeters(point: LonLat, line: readonly LonLat[]): number {
  const metersPerDegree = EARTH_RADIUS_M * RAD;
  const xScale = metersPerDegree * Math.cos(point[1] * RAD);
  // Plane coordinates relative to `point`, longitudes wrapped across the antimeridian.
  const toPlane = ([lon, lat]: LonLat): [number, number] => [
    (((((lon - point[0]) % 360) + 540) % 360) - 180) * xScale,
    (lat - point[1]) * metersPerDegree,
  ];
  if (line.length === 1) return distanceMeters(point, line[0]!);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = toPlane(line[i - 1]!);
    const [bx, by] = toPlane(line[i]!);
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    // Where the point's foot falls along the segment, clamped to its ends.
    const t =
      lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSquared));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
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
