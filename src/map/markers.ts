// Stop markers as drawing primitives: circles (pixel-sized, any zoom) and short paths (capsules
// across an interchange's lanes, squares, bars). Built from the snapped stops and each stop's dot
// style; the deck layers in PosterBraidLayer draw them, the stroke pass under the fill pass so
// touching interchanges merge into one shape, as on a metro map.

import type { LonLat } from '@/domain/geo';
import type { DotStyle } from '@/domain/poster';
import { hexToDeck, type DeckColor } from './color';
import { fromLocal, metersPerPixel, toLocal, type Local } from './geo-math';
import type { SnappedStop } from './snap';
import { project } from './view';

/** A stop's dot with sizes in pixels and colors resolved (poster palette applied). */
export interface ResolvedDot {
  shape: DotStyle['shape'];
  /** Diameter (circle, ring), side (square) or length (bar), in pixels. */
  size: number;
  fill: string;
  stroke: string;
}

/** A circle marker, drawn with deck's ScatterplotLayer in pixels. */
export interface CircleMarker {
  stopId: string;
  position: LonLat;
  radius: number;
  fill: DeckColor;
  stroke: DeckColor;
  strokeWidth: number;
}

/** A path marker (capsule, square, bar), drawn with deck's PathLayer with a pixel width. */
export interface PathMarker {
  stopId: string;
  path: LonLat[];
  width: number;
  color: DeckColor;
  rounded: boolean;
}

export interface Markers {
  circles: CircleMarker[];
  /** Outlines, drawn first. */
  strokes: PathMarker[];
  /** Fills, drawn over every outline. */
  fills: PathMarker[];
}

/** Stroke width for a dot of `size` px: thin for circles and squares, thick for rings. */
export function strokeWidthFor(shape: DotStyle['shape'], size: number): number {
  if (shape === 'ring') return Math.max(1.5, size * 0.28);
  return Math.max(1, size * 0.16);
}

/** Moves `p` by `meters` along the unit direction `dir` (local east/north). */
function offset(p: LonLat, dir: Local, meters: number): LonLat {
  return fromLocal(p, [dir[0] * meters, dir[1] * meters]);
}

/** The unit normal (left of travel) of a tangent; east when there is none. */
function normalOf(tangent: Local | null): Local {
  return tangent ? [-tangent[1], tangent[0]] : [1, 0];
}

/**
 * Splits a stop's lanes (ordered across the bundle) where two neighbors are more than `maxGap`
 * meters apart: one stop served on two separate streets gets two markers, not one long capsule.
 */
export function laneClusters(lanes: readonly LonLat[], maxGap: number): LonLat[][] {
  const clusters: LonLat[][] = [];
  let current: LonLat[] = [];
  for (const lane of lanes) {
    const previous = current.at(-1);
    if (previous) {
      const d = toLocal(previous, lane);
      if (Math.hypot(d[0], d[1]) > maxGap) {
        clusters.push(current);
        current = [];
      }
    }
    current.push(lane);
  }
  if (current.length > 0) clusters.push(current);
  return clusters;
}

/** The smallest a crowded stop's dot gets, as a share of its size. */
export const MIN_CROWD_SCALE = 0.55;

const keyOf = (cx: number, cy: number): string => `${cx},${cy}`;

/** A stop on screen, for crowding: its center in world pixels and its dot's diameter. */
interface Placed {
  id: string;
  x: number;
  y: number;
  size: number;
  /** Interchanges keep their size: they are the stops people look for. */
  keep: boolean;
}

/**
 * How much to shrink each stop's dot where stops crowd (dense city centers, parallel streets):
 * a dot shrinks until it clears its nearest neighbor by a small gap, down to MIN_CROWD_SCALE of
 * its size. Interchanges never shrink; their neighbors make room for them. Stops with room keep
 * their size, so only the crowded part of the map gets lighter. 1 for every stop not listed.
 */
export function crowdingScales(
  stops: readonly SnappedStop[],
  sizeOf: (stopId: string) => number,
  zoom: number,
): Map<string, number> {
  const world = 512 * 2 ** zoom;
  const placed: Placed[] = [];
  let maxSize = 0;
  for (const stop of stops) {
    const size = sizeOf(stop.stopId);
    if (size <= 0) continue;
    const [x, y] = project(stop.center);
    placed.push({
      id: stop.stopId,
      x: (x / 512) * world,
      y: (y / 512) * world,
      size,
      keep: stop.lanes.length > 1,
    });
    maxSize = Math.max(maxSize, size);
  }
  const scales = new Map<string, number>();
  if (placed.length < 2 || maxSize <= 0) return scales;
  // A grid of cells as big as the largest dot plus its gap: neighbors that could touch a dot
  // are in its own cell or the eight around it.
  const cell = maxSize * 1.3 + 2;
  const grid = new Map<string, Placed[]>();
  for (const p of placed) {
    const key = keyOf(Math.floor(p.x / cell), Math.floor(p.y / cell));
    const list = grid.get(key);
    if (list) list.push(p);
    else grid.set(key, [p]);
  }
  for (const p of placed) {
    if (p.keep) continue;
    const gap = Math.max(1, p.size * 0.12);
    const cx = Math.floor(p.x / cell);
    const cy = Math.floor(p.y / cell);
    let scale = 1;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const q of grid.get(keyOf(cx + dx, cy + dy)) ?? []) {
          if (q === p) continue;
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          // Room for this dot's radius: the distance less the neighbor's radius (full size for
          // an interchange, else as small as it may get) and the gap.
          const other = (q.keep ? q.size : q.size * MIN_CROWD_SCALE) / 2;
          const room = (d - other - gap) * 2;
          scale = Math.min(scale, room / p.size);
        }
      }
    }
    if (scale < 1) scales.set(p.id, Math.max(MIN_CROWD_SCALE, scale));
  }
  return scales;
}

/**
 * Markers for snapped stops at the current `zoom` (pixel sizes become meters there, for squares,
 * bars and lane gaps). `lineWidth` and `spacing` are the routes' in pixels: an interchange's
 * capsule joins lanes that sit side by side (within 1.6 line pitches), and bars reach just past
 * the outer lanes. Crowded stops get smaller dots (crowdingScales).
 */
export function buildMarkers(
  stops: readonly SnappedStop[],
  dotOf: (stopId: string) => ResolvedDot | null,
  zoom: number,
  lineWidth: number,
  spacing = 0,
): Markers {
  const markers: Markers = { circles: [], strokes: [], fills: [] };
  const shown = (id: string): number => {
    const dot = dotOf(id);
    return dot && dot.shape !== 'none' && dot.shape !== 'bar' ? dot.size : 0;
  };
  const scales = crowdingScales(stops, shown, zoom);
  for (const stop of stops) {
    const dot = dotOf(stop.stopId);
    if (!dot || dot.shape === 'none' || dot.size <= 0) continue;
    const scale = scales.get(stop.stopId) ?? 1;
    const sized: ResolvedDot = scale < 1 ? { ...dot, size: dot.size * scale } : dot;
    const mpp = metersPerPixel(stop.center[1], zoom);
    const lanes = stop.lanes.length > 0 ? stop.lanes.map((l) => l.position) : [stop.center];
    const maxGap = ((lineWidth + spacing) * 1.6 + 1) * mpp;
    for (const cluster of laneClusters(lanes, maxGap)) {
      addMarker(markers, stop, cluster, sized, mpp, lineWidth, dot.size);
    }
  }
  return markers;
}

/** One marker over `lanes` (side by side) of a stop. */
function addMarker(
  markers: Markers,
  stop: SnappedStop,
  lanes: readonly LonLat[],
  dot: ResolvedDot,
  mpp: number,
  lineWidth: number,
  fullSize = dot.size,
): void {
  const fill = hexToDeck(dot.fill);
  const stroke = hexToDeck(dot.stroke);
  // A shrunk dot keeps its outline's weight (so the map's line weights stay even), up to a
  // third of its size.
  const sw = Math.min(strokeWidthFor(dot.shape, fullSize), dot.size * 0.3);
  let first = lanes[0] ?? stop.center;
  let last = lanes.at(-1) ?? first;
  const multi = lanes.length > 1;
  // Direction across the bundle: from the first lane to the last, else the line's normal.
  const span = toLocal(first, last);
  const spanLength = Math.hypot(span[0], span[1]);
  let across: Local =
    multi && spanLength > 0 ? [span[0] / spanLength, span[1] / spanLength] : normalOf(stop.tangent);
  if (multi && stop.tangent) {
    // Square across the line: the lanes' nearest points can sit a little apart along the
    // street, which would tilt the capsule. Measure them across the line's normal instead, at
    // their mean position along it.
    const t = stop.tangent;
    const n = normalOf(t);
    let lo = Infinity;
    let hi = -Infinity;
    let along = 0;
    for (const lane of lanes) {
      const p = toLocal(first, lane);
      const d = p[0] * n[0] + p[1] * n[1];
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
      along += p[0] * t[0] + p[1] * t[1];
    }
    along /= lanes.length;
    const origin = first;
    first = fromLocal(origin, [t[0] * along + n[0] * lo, t[1] * along + n[1] * lo]);
    last = fromLocal(origin, [t[0] * along + n[0] * hi, t[1] * along + n[1] * hi]);
    across = n;
  }
  const id = stop.stopId;

  if (dot.shape === 'circle' || dot.shape === 'ring') {
    if (!multi) {
      markers.circles.push({
        stopId: id,
        position: first,
        radius: dot.size / 2,
        fill,
        stroke,
        strokeWidth: sw,
      });
      return;
    }
    // An interchange: a capsule from the first lane to the last.
    markers.strokes.push({
      stopId: id,
      path: [first, last],
      width: dot.size,
      color: stroke,
      rounded: true,
    });
    markers.fills.push({
      stopId: id,
      path: [first, last],
      width: Math.max(0.5, dot.size - 2 * sw),
      color: fill,
      rounded: true,
    });
    return;
  }

  if (dot.shape === 'square') {
    const half = (dot.size / 2) * mpp;
    // Squares sit square to the line: along `across`, extended by half a side at each end.
    markers.strokes.push({
      stopId: id,
      path: [offset(first, across, -half), offset(last, across, half)],
      width: dot.size,
      color: stroke,
      rounded: false,
    });
    const inner = Math.max(0, half - sw * mpp);
    markers.fills.push({
      stopId: id,
      path: [offset(first, across, -inner), offset(last, across, inner)],
      width: Math.max(0.5, dot.size - 2 * sw),
      color: fill,
      rounded: false,
    });
    return;
  }

  // A bar across the lanes, reaching past the outer lanes by a share of the dot size.
  const reach = (lineWidth / 2 + dot.size * 0.35) * mpp;
  markers.strokes.push({
    stopId: id,
    path: [offset(first, across, -reach), offset(last, across, reach)],
    width: Math.max(2, dot.size * 0.3),
    color: stroke,
    rounded: true,
  });
}
