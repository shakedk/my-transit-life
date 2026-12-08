// Stop markers as drawing primitives: circles (pixel-sized, any zoom) and short paths (capsules
// across an interchange's lanes, squares, bars). Built from the snapped stops and each stop's dot
// style; the deck layers in PosterBraidLayer draw them, the stroke pass under the fill pass so
// touching interchanges merge into one shape, as on a metro map.

import type { LonLat } from '@/domain/geo';
import type { DotStyle } from '@/domain/poster';
import { hexToDeck, type DeckColor } from './color';
import { fromLocal, metersPerPixel, toLocal, type Local } from './geo-math';
import type { SnappedStop } from './snap';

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
 * Markers for snapped stops at the current `zoom` (pixel sizes become meters there, for squares
 * and bars). `lineWidth` is the route line width in pixels (bars reach just past the lanes).
 */
export function buildMarkers(
  stops: readonly SnappedStop[],
  dotOf: (stopId: string) => ResolvedDot | null,
  zoom: number,
  lineWidth: number,
): Markers {
  const markers: Markers = { circles: [], strokes: [], fills: [] };
  for (const stop of stops) {
    const dot = dotOf(stop.stopId);
    if (!dot || dot.shape === 'none' || dot.size <= 0) continue;
    const mpp = metersPerPixel(stop.center[1], zoom);
    const fill = hexToDeck(dot.fill);
    const stroke = hexToDeck(dot.stroke);
    const sw = strokeWidthFor(dot.shape, dot.size);
    const first = stop.lanes[0]?.position ?? stop.center;
    const last = stop.lanes.at(-1)?.position ?? stop.center;
    const multi = stop.lanes.length > 1;
    // Direction across the bundle: from the first lane to the last, else the line's normal.
    const span = toLocal(first, last);
    const spanLength = Math.hypot(span[0], span[1]);
    const across: Local =
      multi && spanLength > 0
        ? [span[0] / spanLength, span[1] / spanLength]
        : normalOf(stop.tangent);
    const id = stop.stopId;

    if (dot.shape === 'circle' || dot.shape === 'ring') {
      if (!multi) {
        markers.circles.push({
          stopId: id,
          position: stop.center,
          radius: dot.size / 2,
          fill,
          stroke,
          strokeWidth: sw,
        });
        continue;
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
      continue;
    }

    if (dot.shape === 'square') {
      const half = (dot.size / 2) * mpp;
      // Squares sit square to the line: along `across`, extended by half a side at each end.
      const a = offset(first, across, -half);
      const b = offset(last, across, half);
      markers.strokes.push({
        stopId: id,
        path: [a, b],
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
      continue;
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
  return markers;
}
