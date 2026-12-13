// The poster's routes as transit-braid input: one LineString per route (the longest part of its
// MultiLineString), keyed by the route's id, plus the checks braid would refuse. A refused first
// call draws nothing, so we check here first and fall back to plain lines (see PosterMap).
// Report: scratchpad reports/braid-integration.md §5.

import type { RoutesInput } from 'transit-braid';
import type { PosterRoute } from '@/domain/poster';
import { bounds, lineLength, lonLat, toLocal, type Position } from './geo-math';
import { KeyedCache, objectId } from './keyed-cache';

/** transit-braid's hard limits (braid report §5): we refuse before it does. */
export const BRAID_LIMITS = {
  routes: 70,
  /** Width and height of the routes' bounding box, in meters. */
  span: 200_000,
  /** All routes together, in meters. */
  totalLength: 2_000_000,
} as const;

type Line = [number, number][];

/** The route's longest part with repeated points removed, or null when it has < 2 points. */
export function routeLine(route: PosterRoute): Line | null {
  let best: Line | null = null;
  let bestLength = -1;
  for (const part of route.geometry.coordinates) {
    const line: Line = [];
    for (const p of part) {
      const last = line.at(-1);
      if (!last || last[0] !== p[0] || last[1] !== p[1]) line.push([p[0], p[1]]);
    }
    if (line.length < 2) continue;
    const length = lineLength(line);
    if (length > bestLength) {
      best = line;
      bestLength = length;
    }
  }
  return best;
}

/** The braid input for the poster's routes (routes without a usable line are left out). */
export function toBraidRoutes(routes: readonly PosterRoute[]): RoutesInput {
  const features: RoutesInput['features'][number][] = [];
  for (const route of routes) {
    const line = routeLine(route);
    if (!line) continue;
    features.push({
      type: 'Feature',
      id: route.id,
      properties: { color: route.color },
      geometry: { type: 'LineString', coordinates: line },
    });
  }
  return { type: 'FeatureCollection', features };
}

const braidInputs = new KeyedCache<RoutesInput>(16);

/**
 * The braid input for these routes, the same object for as long as no route's id or geometry
 * changes (a color change keeps it): BraidLayer recomputes on a new object.
 */
export function braidRoutesFor(routes: readonly PosterRoute[]): RoutesInput {
  const key = routes.map((r) => `${r.id}#${objectId(r.geometry)}`).join('|');
  return braidInputs.get(key, () => toBraidRoutes(routes));
}

/**
 * Why braid would refuse these routes, or null when it should accept them. Checked: the route
 * count, the bounding box (200 km a side), the total length (2,000 km) and the antimeridian.
 */
export function braidProblem(input: RoutesInput): string | null {
  if (input.features.length > BRAID_LIMITS.routes) {
    return `More than ${BRAID_LIMITS.routes} routes`;
  }
  let total = 0;
  const points: Position[] = [];
  for (const feature of input.features) {
    const line = feature.geometry.coordinates;
    total += lineLength(line);
    let previous: Position | null = null;
    for (const p of line) {
      points.push(p);
      if (previous && Math.abs((p[0] ?? 0) - (previous[0] ?? 0)) > 180) {
        return 'A route crosses the antimeridian';
      }
      previous = p;
    }
  }
  if (total > BRAID_LIMITS.totalLength) return 'The routes are longer than 2,000 km together';
  const box = bounds(points);
  if (box) {
    const [w, s, e, n] = box;
    const mid = lonLat([(w + e) / 2, (s + n) / 2]);
    const width = toLocal(mid, [e, mid[1]])[0] - toLocal(mid, [w, mid[1]])[0];
    const height = toLocal(mid, [mid[0], n])[1] - toLocal(mid, [mid[0], s])[1];
    if (width > BRAID_LIMITS.span || height > BRAID_LIMITS.span) {
      return 'The routes spread over more than 200 km';
    }
  }
  return null;
}
