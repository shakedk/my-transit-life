// The map view: the poster stores center, zoom (at a 1,000-px-wide poster, src/domain/paper.ts)
// and bearing. deck.gl and the basemaps want the zoom at the actual CSS width. This module
// converts between the two, compares views, and fits a view to some routes.

import type { Bbox } from '@/domain/area';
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

/** A longitude folded into -180..180. */
export function wrapLongitude(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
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
  const lon = wrapLongitude(state.longitude);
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

/**
 * The area a map box `box` poster units big shows at `view`: west, south, east, north around its
 * four corners (a turned map shows a larger area). Longitudes may pass ±180 near the antimeridian.
 */
export function viewBounds(view: PosterView, box: { width: number; height: number }): Bbox {
  const scale = 2 ** view.zoom;
  const [cx, cy] = project(view.center);
  const rad = (view.bearing * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = box.width / 2 / scale;
  const hh = box.height / 2 / scale;
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ] as const) {
    // Screen back to world: the inverse of fitView's turn by -bearing.
    const [lon, lat] = unproject([cx + x * cos - y * sin, cy + x * sin + y * cos]);
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [west, south, east, north];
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

/**
 * The longitudes of `points` moved by whole turns so that they span the least: a route across
 * the antimeridian (179.5° to -179.4°) becomes 179.5° to 180.6° instead of spanning the globe.
 * Points that already span the least come back as they are (only copied).
 */
export function unwrapLongitudes(
  points: readonly (readonly [number, number])[],
): [number, number][] {
  const out = points.map((p): [number, number] => [p[0], p[1]]);
  if (out.length < 2) return out;
  const lons = [...new Set(out.map((p) => wrapLongitude(p[0])))].toSorted((a, b) => a - b);
  const first = lons[0] ?? 0;
  const last = lons.at(-1) ?? 0;
  // The widest empty arc of longitude: the map's seam belongs there.
  let gap = first + 360 - last;
  let seam: number | null = null;
  for (let i = 1; i < lons.length; i += 1) {
    const a = lons[i - 1] ?? 0;
    const b = lons[i] ?? 0;
    if (b - a > gap) {
      gap = b - a;
      seam = b;
    }
  }
  const raw = out.map((p) => p[0]);
  const rawSpan = Math.max(...raw) - Math.min(...raw);
  if (seam === null || 360 - gap >= rawSpan - 1e-9) return out;
  // Longitudes west of the seam move one turn east.
  const cut = seam;
  return out.map((p) => {
    const lon = wrapLongitude(p[0]);
    return [lon < cut ? lon + 360 : lon, p[1]];
  });
}

/** Space around fitted content, in poster units: one number for every side, or each side. */
export type Padding = number | { top: number; right: number; bottom: number; left: number };

/** A rectangle relative to a point, in poster units on screen (x right, y down). */
export interface OffsetBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Something fixed-size drawn beside a point (a stop's label): it keeps its size in poster units
 * whatever the zoom, while the map scales. `boxes` are the places it may go; the fit assumes it
 * takes the one that sticks out least, as automatic labels flip away from the map's edge.
 */
export interface FitDecoration {
  at: readonly [number, number];
  boxes: readonly OffsetBox[];
}

export interface FitViewOptions {
  padding?: Padding | undefined;
  bearing?: number | undefined;
  maxZoom?: number | undefined;
  /** Labels and other fixed-size things beside points, kept inside the padded box too. */
  decorations?: readonly FitDecoration[] | undefined;
  /**
   * Never zoom closer than showing this many meters across the padded box's shorter side: a
   * single stop, or a few close together, still shows its neighborhood. Default 0 (no limit).
   */
  minSpanMeters?: number | undefined;
}

/** Ground meters per pixel at zoom 0 on the equator (512-px tiles). */
const METERS_PER_PX_Z0 = (2 * Math.PI * 6378137) / 512;

/**
 * The view that fits `points` (and their `decorations`) into a map box `width` × `height` poster
 * units with `padding` around them, keeping `bearing`. The zoom is at a 1,000-px poster, as the
 * document stores it. Points across the antimeridian are unwrapped first. Null when there are
 * no points.
 */
export function fitView(
  points: Iterable<readonly [number, number]>,
  box: { width: number; height: number },
  options: FitViewOptions = {},
): PosterView | null {
  const bearing = options.bearing ?? 0;
  const p = options.padding ?? 40;
  const pad = typeof p === 'number' ? { top: p, right: p, bottom: p, left: p } : p;
  const rad = (bearing * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const decorations = options.decorations ?? [];
  const all = unwrapLongitudes([...points, ...decorations.map((d) => d.at)]);
  const count = all.length - decorations.length;
  if (count <= 0) return null;
  // Screen = world rotated by -bearing (a map turned by `bearing` shows north rotated left).
  const rotated = all.map((point): [number, number] => {
    const [x, y] = project(point);
    return [x * cos + y * sin, -x * sin + y * cos];
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let latSum = 0;
  for (let i = 0; i < count; i += 1) {
    const [rx, ry] = rotated[i] ?? [0, 0];
    minX = Math.min(minX, rx);
    maxX = Math.max(maxX, rx);
    minY = Math.min(minY, ry);
    maxY = Math.max(maxY, ry);
    latSum += all[i]?.[1] ?? 0;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const availW = Math.max(1, box.width - pad.left - pad.right);
  const availH = Math.max(1, box.height - pad.top - pad.bottom);
  let maxZoom = options.maxZoom ?? 17;
  if (options.minSpanMeters && options.minSpanMeters > 0) {
    const lat = Math.max(-85, Math.min(85, latSum / count));
    const perUnitZ0 = METERS_PER_PX_Z0 * Math.cos((lat * Math.PI) / 180);
    maxZoom = Math.min(
      maxZoom,
      Math.log2((Math.min(availW, availH) * perUnitZ0) / options.minSpanMeters),
    );
  }
  const spanX = Math.max(maxX - minX, 1e-12);
  const spanY = Math.max(maxY - minY, 1e-12);
  const pointsZoom = Math.min(Math.log2(availW / spanX), Math.log2(availH / spanY), maxZoom);

  // The content's extent at a zoom, in poster units: the points scaled, and each decoration in
  // the place that sticks out of the points' box least (relative to the room left on that axis,
  // so a label beside a tall line goes sideways rather than above it).
  const extent = (zoom: number) => {
    const s = 2 ** zoom;
    const bx0 = minX * s;
    const bx1 = maxX * s;
    const by0 = minY * s;
    const by1 = maxY * s;
    const roomX = Math.max(1, availW - (bx1 - bx0));
    const roomY = Math.max(1, availH - (by1 - by0));
    let x0 = bx0;
    let x1 = bx1;
    let y0 = by0;
    let y1 = by1;
    for (let i = 0; i < decorations.length; i += 1) {
      const [rx, ry] = rotated[count + i] ?? [0, 0];
      const px = rx * s;
      const py = ry * s;
      let best: OffsetBox | null = null;
      let bestGrowth = Infinity;
      for (const b of decorations[i]?.boxes ?? []) {
        const growth =
          (Math.max(0, bx0 - (px + b.x0)) + Math.max(0, px + b.x1 - bx1)) / roomX +
          (Math.max(0, by0 - (py + b.y0)) + Math.max(0, py + b.y1 - by1)) / roomY;
        if (growth < bestGrowth - 1e-9) {
          best = b;
          bestGrowth = growth;
        }
      }
      if (!best) continue;
      x0 = Math.min(x0, px + best.x0);
      x1 = Math.max(x1, px + best.x1);
      y0 = Math.min(y0, py + best.y0);
      y1 = Math.max(y1, py + best.y1);
    }
    return { x0, x1, y0, y1 };
  };
  const fits = (zoom: number): boolean => {
    const e = extent(zoom);
    return e.x1 - e.x0 <= availW + 1e-6 && e.y1 - e.y0 <= availH + 1e-6;
  };

  let zoom = pointsZoom;
  if (decorations.length > 0 && !fits(zoom)) {
    // The labels need room the points alone did not: zoom out until they fit. Labels wider than
    // the box never fit: stop 4 zoom levels out (they are hidden there anyway).
    let lo = pointsZoom - 4;
    let hi = pointsZoom;
    if (fits(lo)) {
      for (let i = 0; i < 30; i += 1) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid;
        else hi = mid;
      }
    }
    zoom = lo;
  }
  zoom = round(Math.max(ZOOM_RANGE.min, Math.min(ZOOM_RANGE.max, zoom)), 4);
  // The content's center sits in the middle of the padded area; the map's center is the box's.
  const scale = 2 ** zoom;
  const e = extent(zoom);
  const cx = (e.x0 + e.x1 + pad.right - pad.left) / 2 / scale;
  const cy = (e.y0 + e.y1 + pad.bottom - pad.top) / 2 / scale;
  // Rotate the center back to world pixels.
  const center = unproject([cx * cos - cy * sin, cx * sin + cy * cos]);
  return {
    center: [round(wrapLongitude(center[0]), 6), round(center[1], 6)],
    zoom,
    bearing: round(normalizeBearing(bearing), 2),
  };
}
