// The map view: the poster stores center, zoom (at a 1,000-px-wide poster, src/domain/paper.ts)
// and bearing. deck.gl and the basemaps want the zoom at the actual CSS width. This module
// converts between the two, compares views, and fits a view to some routes.

import type { LonLat } from '@/domain/geo';
import { POSTER_WIDTH_UNITS, zoomAtWidth } from '@/domain/paper';
import type { PosterView } from '@/domain/poster';

/** deck.gl's map view state (pitch is always 0: a poster is flat). */
export interface DeckViewState {
  longitude: number;
  latitude: number;
  zoom: number;
  bearing: number;
  pitch: number;
}

/** Largest latitude Web Mercator shows. */
const MAX_LAT = 85.051129;
const ZOOM_RANGE = { min: 0, max: 22 } as const;

const round = (v: number, digits: number): number => {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
};

/** Degrees folded into -180..180. */
export function normalizeBearing(bearing: number): number {
  const b = ((((bearing + 180) % 360) + 360) % 360) - 180;
  return b === -180 ? 180 : b;
}

/** The deck.gl view state for a poster drawn `posterWidthPx` CSS pixels wide. */
export function toDeckViewState(view: PosterView, posterWidthPx: number): DeckViewState {
  return {
    longitude: view.center[0],
    latitude: view.center[1],
    zoom: zoomAtWidth(view.zoom, Math.max(1, posterWidthPx)),
    bearing: view.bearing,
    pitch: 0,
  };
}

/** The poster view for a deck.gl view state (rounded so documents stay tidy). */
export function fromDeckViewState(state: DeckViewState, posterWidthPx: number): PosterView {
  const zoom = state.zoom - Math.log2(Math.max(1, posterWidthPx) / POSTER_WIDTH_UNITS);
  const lon = ((((state.longitude + 180) % 360) + 360) % 360) - 180;
  return {
    center: [round(lon, 6), round(Math.max(-MAX_LAT, Math.min(MAX_LAT, state.latitude)), 6)],
    zoom: round(Math.max(ZOOM_RANGE.min, Math.min(ZOOM_RANGE.max, zoom)), 4),
    bearing: round(normalizeBearing(state.bearing), 2),
  };
}

/** True when two views are the same to within rounding. */
export function sameView(a: PosterView, b: PosterView): boolean {
  return (
    Math.abs(a.center[0] - b.center[0]) < 1e-6 &&
    Math.abs(a.center[1] - b.center[1]) < 1e-6 &&
    Math.abs(a.zoom - b.zoom) < 1e-4 &&
    Math.abs(normalizeBearing(a.bearing - b.bearing)) < 1e-2
  );
}

/** Web Mercator at zoom 0 with 512-px tiles: lon/lat to world pixels (y down). */
export function project(p: LonLat): [number, number] {
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, p[1]));
  const s = Math.sin((lat * Math.PI) / 180);
  return [((p[0] + 180) / 360) * 512, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 512];
}

/** The inverse of project. */
export function unproject(xy: readonly [number, number]): LonLat {
  const lon = (xy[0] / 512) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * xy[1]) / 512;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return [lon, lat];
}

/** Space around fitted content, in poster units: one number for every side, or each side. */
export type Padding = number | { top: number; right: number; bottom: number; left: number };

/**
 * The view that fits `points` into a map box `width` × `height` poster units with `padding`
 * around them, keeping `bearing`. The zoom is at a 1,000-px poster, as the document stores it.
 * Null when there are no points.
 */
export function fitView(
  points: Iterable<readonly [number, number]>,
  box: { width: number; height: number },
  options: { padding?: Padding; bearing?: number; maxZoom?: number } = {},
): PosterView | null {
  const bearing = options.bearing ?? 0;
  const p = options.padding ?? 40;
  const pad = typeof p === 'number' ? { top: p, right: p, bottom: p, left: p } : p;
  const rad = (bearing * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Screen = world rotated by -bearing (a map turned by `bearing` shows north rotated left).
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    const [x, y] = project([point[0], point[1]]);
    const rx = x * cos + y * sin;
    const ry = -x * sin + y * cos;
    minX = Math.min(minX, rx);
    maxX = Math.max(maxX, rx);
    minY = Math.min(minY, ry);
    maxY = Math.max(maxY, ry);
  }
  if (!Number.isFinite(minX)) return null;
  const spanX = Math.max(maxX - minX, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const availW = Math.max(1, box.width - pad.left - pad.right);
  const availH = Math.max(1, box.height - pad.top - pad.bottom);
  const zoom = Math.min(
    Math.log2(availW / spanX),
    Math.log2(availH / spanY),
    options.maxZoom ?? 17,
  );
  // The content's center sits in the middle of the padded area; the map's center is the box's.
  const scale = 2 ** zoom;
  const cx = (minX + maxX) / 2 + (pad.right - pad.left) / 2 / scale;
  const cy = (minY + maxY) / 2 + (pad.bottom - pad.top) / 2 / scale;
  // Rotate the center back to world pixels.
  const center = unproject([cx * cos - cy * sin, cx * sin + cy * cos]);
  return {
    center: [round(center[0], 6), round(center[1], 6)],
    zoom: round(Math.max(ZOOM_RANGE.min, Math.min(ZOOM_RANGE.max, zoom)), 4),
    bearing: round(normalizeBearing(bearing), 2),
  };
}
