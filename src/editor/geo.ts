// Small map maths the editor needs, without a map library: ordering a route's stops, fitting the
// view to the routes, and nudging a stop by poster units. Web Mercator with 512-pixel tiles, the
// same projection deck.gl, MapLibre and Mapbox use, so "zoom" means the same thing everywhere.

import type { LonLat, MultiLineString } from '@/domain/geo';
import type { PosterView } from '@/domain/poster';

const TILE_SIZE = 512;
const MAX_LAT = 85.051129;

/** A point in Mercator "world" units at zoom 0 (0..512 across, 0..512 down). */
function project([lon, lat]: LonLat): [number, number] {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  const x = ((lon + 180) / 360) * TILE_SIZE;
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE_SIZE;
  return [x, y];
}

function unproject([x, y]: [number, number]): LonLat {
  const lon = (x / TILE_SIZE) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / TILE_SIZE;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return [wrapLon(lon), Math.max(-MAX_LAT, Math.min(MAX_LAT, lat))];
}

function wrapLon(lon: number): number {
  if (lon >= -180 && lon <= 180) return lon;
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** The longest line of a route (feeds repeat each direction and branch as its own line). */
export function longestLine(geometry: MultiLineString): LonLat[] {
  let best: LonLat[] = [];
  let bestLength = -1;
  for (const line of geometry.coordinates) {
    let length = 0;
    for (let i = 1; i < line.length; i++) {
      const from = line[i - 1];
      const to = line[i];
      if (!from || !to) continue;
      const a = project(from);
      const b = project(to);
      length += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    if (length > bestLength) {
      best = line;
      bestLength = length;
    }
  }
  return best;
}

/**
 * How far along `line` the point lies (in world units), found by projecting it onto the nearest
 * segment. Used to sort stops in riding order.
 */
function distanceAlong(line: readonly LonLat[], point: LonLat): number {
  const p = project(point);
  let walked = 0;
  let bestDistance = Infinity;
  let bestAlong = 0;
  for (let i = 1; i < line.length; i++) {
    const from = line[i - 1];
    const to = line[i];
    if (!from || !to) continue;
    const a = project(from);
    const b = project(to);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSq = dx * dx + dy * dy;
    const t =
      lengthSq === 0
        ? 0
        : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq));
    const cx = a[0] + t * dx;
    const cy = a[1] + t * dy;
    const d = Math.hypot(p[0] - cx, p[1] - cy);
    if (d < bestDistance) {
      bestDistance = d;
      bestAlong = walked + t * Math.sqrt(lengthSq);
    }
    walked += Math.sqrt(lengthSq);
  }
  return bestAlong;
}

/** `items` sorted in riding order along the route's longest line (stable for ties). */
export function orderAlong<T>(
  geometry: MultiLineString,
  items: readonly T[],
  position: (item: T) => LonLat,
): T[] {
  const line = longestLine(geometry);
  if (line.length < 2) return [...items];
  return items
    .map((item, index) => ({ item, index, along: distanceAlong(line, position(item)) }))
    .toSorted((a, b) => a.along - b.along || a.index - b.index)
    .map((entry) => entry.item);
}

/** Distance between two points in metres (haversine). */
export function metresBetween(a: LonLat, b: LonLat): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The view that fits `geometries` into a map box `width` × `height` poster units wide, with a
 * margin. Null when there is nothing to fit. Zoom is at POSTER_WIDTH_UNITS (src/domain/paper.ts).
 */
export function fitView(
  geometries: readonly MultiLineString[],
  box: { width: number; height: number },
  margin = 0.12,
): PosterView | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const geometry of geometries) {
    for (const line of geometry.coordinates) {
      for (const point of line) {
        const [x, y] = project(point);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  if (!Number.isFinite(minX)) return null;
  const spanX = Math.max(maxX - minX, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const usableW = box.width * (1 - 2 * margin);
  const usableH = box.height * (1 - 2 * margin);
  const zoom = Math.log2(Math.min(usableW / spanX, usableH / spanY));
  return {
    center: unproject([(minX + maxX) / 2, (minY + maxY) / 2]),
    zoom: Math.max(0, Math.min(22, zoom)),
    bearing: 0,
  };
}

/**
 * `position` moved by (dx, dy) poster units on screen (x right, y down) at the poster's view: one
 * poster unit is one pixel at POSTER_WIDTH_UNITS wide. The view's bearing turns the screen.
 */
export function nudgeLonLat(position: LonLat, dx: number, dy: number, view: PosterView): LonLat {
  // At view.zoom the poster is POSTER_WIDTH_UNITS pixels wide, so a poster unit is a pixel.
  const scale = 2 ** view.zoom;
  const angle = (view.bearing * Math.PI) / 180;
  // Screen to world: undo the map's rotation (bearing turns the map counter-clockwise on screen).
  const wx = (dx * Math.cos(angle) - dy * Math.sin(angle)) / scale;
  const wy = (dx * Math.sin(angle) + dy * Math.cos(angle)) / scale;
  const [x, y] = project(position);
  return unproject([x + wx, y + wy]);
}
