// Small geometry helpers for the map: meters per pixel, a local flat projection around a point,
// the nearest point on a line, and turning screen offsets into ground directions under a
// rotated map. Pure; the lines we work on are a few km long, so a flat local projection is
// accurate to well under a pixel.

import type { LonLat } from '@/domain/geo';

/** Web Mercator's earth radius in meters (MapLibre, Mapbox and deck.gl use it). */
export const EARTH_RADIUS_M = 6378137;
const DEG = Math.PI / 180;

/** A GeoJSON position: [lon, lat], maybe more (ignored). braid's output uses this shape. */
export type Position = readonly number[];

/** Ground meters per CSS pixel at `latitude` and `zoom` (512-px tiles, like deck.gl/MapLibre). */
export function metersPerPixel(latitude: number, zoom: number): number {
  return (2 * Math.PI * EARTH_RADIUS_M * Math.cos(latitude * DEG)) / (512 * 2 ** zoom);
}

/** A point in meters east (x) and north (y) of a reference point. */
export type Local = [number, number];

/** Projects `p` to meters east/north of `ref` (equirectangular at ref's latitude). */
export function toLocal(ref: LonLat, p: Position): Local {
  const k = Math.cos(ref[1] * DEG);
  return [
    ((p[0] ?? 0) - ref[0]) * DEG * EARTH_RADIUS_M * k,
    ((p[1] ?? 0) - ref[1]) * DEG * EARTH_RADIUS_M,
  ];
}

/** The inverse of toLocal. */
export function fromLocal(ref: LonLat, local: Local): LonLat {
  const k = Math.cos(ref[1] * DEG);
  return [
    ref[0] + local[0] / (DEG * EARTH_RADIUS_M * (k === 0 ? 1e-12 : k)),
    ref[1] + local[1] / (DEG * EARTH_RADIUS_M),
  ];
}

/** A position as LonLat (missing parts are 0). */
export function lonLat(p: Position): LonLat {
  return [p[0] ?? 0, p[1] ?? 0];
}

export interface NearestPoint {
  /** The nearest point on the line. */
  point: LonLat;
  /** Its distance from the query point, in meters. */
  distance: number;
  /** Unit direction of the line there, in local meters (east, north). */
  tangent: Local;
  /** Index of the segment it lies on. */
  segment: number;
}

/**
 * The point of `line` nearest to `p`, or null for a line with fewer than two distinct points.
 * Zero-length segments are skipped; the tangent of the chosen segment comes back too.
 */
export function nearestOnLine(line: readonly Position[], p: LonLat): NearestPoint | null {
  let best: NearestPoint | null = null;
  let previous: Local | null = null;
  line.forEach((position, i) => {
    const b = toLocal(p, position);
    const a = previous;
    previous = b;
    if (!a) return;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return;
    // The query point is the origin of the local frame.
    const t = Math.min(1, Math.max(0, -(a[0] * dx + a[1] * dy) / len2));
    const x = a[0] + dx * t;
    const y = a[1] + dy * t;
    const distance = Math.hypot(x, y);
    if (best === null || distance < best.distance) {
      const len = Math.sqrt(len2);
      best = {
        point: fromLocal(p, [x, y]),
        distance,
        tangent: [dx / len, dy / len],
        segment: i - 1,
      };
    }
  });
  return best;
}

/**
 * A screen offset (pixels right, pixels down) as a ground direction (east, north) in the same
 * pixel units, when the map is rotated by `bearing` degrees (clockwise from north, as deck.gl).
 */
export function screenToGround(dx: number, dy: number, bearing: number): Local {
  const b = bearing * DEG;
  const up = -dy;
  return [dx * Math.cos(b) + up * Math.sin(b), -dx * Math.sin(b) + up * Math.cos(b)];
}

/** The inverse of screenToGround: a ground direction (east, north) as screen (right, down). */
export function groundToScreen(east: number, north: number, bearing: number): [number, number] {
  const b = bearing * DEG;
  const right = east * Math.cos(b) - north * Math.sin(b);
  const up = east * Math.sin(b) + north * Math.cos(b);
  return [right, -up];
}

/** Length of a line in meters. */
export function lineLength(line: readonly Position[]): number {
  let total = 0;
  let previous: Position | null = null;
  for (const p of line) {
    if (previous) {
      const d = toLocal(lonLat(previous), p);
      total += Math.hypot(d[0], d[1]);
    }
    previous = p;
  }
  return total;
}

/** [west, south, east, north] of some points, or null when there are none. */
export function bounds(points: Iterable<Position>): [number, number, number, number] | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const p of points) {
    const [x, y] = lonLat(p);
    w = Math.min(w, x);
    s = Math.min(s, y);
    e = Math.max(e, x);
    n = Math.max(n, y);
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}
