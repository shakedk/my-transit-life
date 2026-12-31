// "Fit to routes": the map view that shows some of the poster's routes (or all of them) inside
// the layout's map box, labels included. The editor calls it and stores the result with
// update(); it reads nothing but the poster, so it is a pure function (and deterministic: label
// widths are estimated, not measured, so the same poster always fits the same way).
//
// Also: whether the other orientation would show the routes larger (suggestOrientation), for
// the editor to suggest landscape paper for a wide network.

import { paperMm, posterUnits, type Orientation } from '@/domain/paper';
import { isStopVisible, type Poster, type PosterStop, type PosterView } from '@/domain/poster';
import { routeLine } from '@/map/braid-input';
import { groundToScreen, nearestOnLine } from '@/map/geo-math';
import { labelSide } from '@/map/labels';
import { fitView, type FitDecoration, type OffsetBox, type Padding } from '@/map/view';
import { resolveBox } from './compute-frame';
import type { Rect } from './layout-spec';
import { layoutSpecFor } from './layouts';

export interface FitOptions {
  /** Routes to fit; all of the poster's routes when left out or empty. */
  routeIds?: readonly string[] | undefined;
  /** Another layout than the document's (as PosterView's layoutOverride). */
  layoutId?: string | undefined;
  /**
   * Space around the routes, in poster units. Default: a small margin, plus room for every
   * visible label (each where it sticks out least) and for full-bleed's card.
   */
  padding?: Padding | undefined;
}

/** A single stop (or a tiny route) still shows this much of its neighborhood, in meters. */
const MIN_SPAN_METERS = 1200;

/** Where the layout puts the map on the poster, in poster units. */
export function mapRect(poster: Poster, layoutId?: string): Rect {
  const size = posterUnits(poster.layout.paper, poster.layout.orientation);
  const spec = layoutSpecFor(layoutId ?? poster.layout.id);
  return resolveBox(spec.regions[poster.layout.orientation].map.box, size);
}

/** The map box of the poster's layout, in poster units. */
export function mapBox(poster: Poster, layoutId?: string): { width: number; height: number } {
  const rect = mapRect(poster, layoutId);
  return { width: rect.width, height: rect.height };
}

/**
 * How much of the map's top and bottom the layout covers with cards (full-bleed's title card):
 * wide boxes painted over the map near its top or bottom edge.
 */
export function coveredEdges(poster: Poster, layoutId?: string): { top: number; bottom: number } {
  const size = posterUnits(poster.layout.paper, poster.layout.orientation);
  const regions = layoutSpecFor(layoutId ?? poster.layout.id).regions[poster.layout.orientation];
  const map = resolveBox(regions.map.box, size);
  let top = 0;
  let bottom = 0;
  for (const spec of regions.over) {
    const r = resolveBox(spec.box, size);
    if (r.width < map.width * 0.3 || r.height < 40) continue;
    if (r.y + r.height >= map.y + map.height - 80)
      bottom = Math.max(bottom, map.y + map.height - r.y);
    else if (r.y <= map.y + 80) top = Math.max(top, r.y + r.height - map.y);
  }
  return { top, bottom };
}

/** The margin kept between the content (lines, dots, labels) and the map's edge. */
export function fitMargin(box: { width: number; height: number }): number {
  return Math.max(14, Math.min(box.width, box.height) * 0.035);
}

/** The routes to fit and the points that must show: their lines, and their drawn stops. */
function fitContent(
  poster: Poster,
  routeIds: readonly string[] | undefined,
): { routes: Poster['routes']; stops: PosterStop[]; points: [number, number][] } {
  const wanted = routeIds && routeIds.length > 0 ? new Set(routeIds) : null;
  const routes = wanted ? poster.routes.filter((r) => wanted.has(r.id)) : poster.routes;
  const ids = new Set(routes.map((r) => r.id));
  const points: [number, number][] = [];
  for (const route of routes) points.push(...(routeLine(route) ?? []));
  const stops = poster.stops.filter(
    (stop) =>
      (wanted ? stop.routeIds.some((id) => ids.has(id)) : true) &&
      isStopVisible(stop) &&
      ((stop.dot ?? poster.style.dot).shape !== 'none' || stop.label.visible),
  );
  // Stops off the drawn lines (a branch that is not a route's longest part) must show too.
  for (const stop of stops) points.push([stop.position[0], stop.position[1]]);
  return { routes, stops, points };
}

/**
 * The view that fits the chosen routes (their drawn lines and stops, with their labels) in the
 * map box, keeping the bearing. Across the antimeridian it fits the short way round; a single
 * stop shows its neighborhood. The current view when there is nothing to fit.
 */
export function fitPosterView(poster: Poster, options: FitOptions = {}): PosterView {
  const { stops, points } = fitContent(poster, options.routeIds);
  if (points.length === 0) return poster.view;
  const box = mapBox(poster, options.layoutId);
  const covered = coveredEdges(poster, options.layoutId);
  const margin = fitMargin(box);
  const padding = options.padding ?? {
    top: margin + covered.top,
    right: margin,
    bottom: margin + covered.bottom,
    left: margin,
  };
  return (
    fitView(points, box, {
      padding,
      bearing: poster.view.bearing,
      decorations: options.padding === undefined ? labelDecorations(poster, stops) : [],
      minSpanMeters: MIN_SPAN_METERS,
    }) ?? poster.view
  );
}

// --- Label room -----------------------------------------------------------------------------

/** Rough advance widths in em for a semibold sans (labels use the body font at weight 600). */
function charEm(c: string): number {
  if (c === ' ') return 0.27;
  if ("iljI.,:;!|'’`".includes(c)) return 0.3;
  if ('frt()[]-/'.includes(c)) return 0.4;
  if ('mwMW@'.includes(c)) return 0.88;
  if (c >= 'A' && c <= 'Z') return 0.68;
  if (c >= '0' && c <= '9') return 0.6;
  return 0.57;
}

/**
 * A label's width in poster units at `size`, estimated (deterministic: no font measuring, so
 * fitting gives the same view before and after the fonts load, on screen and in tests).
 */
export function estimateLabelWidth(text: string, size: number): number {
  let em = 0;
  for (const c of text) em += charEm(c);
  return em * size;
}

/** How far a stop's marker reaches from its center, in poster units. */
function markerReach(poster: Poster, stop: PosterStop): number {
  const dot = stop.dot ?? poster.style.dot;
  const line = poster.style.lineWidth;
  // An interchange's capsule spans its lanes, side by side.
  const lanes = ((Math.max(1, stop.routeIds.length) - 1) * (line + poster.style.lineGap)) / 2;
  if (dot.shape === 'none') return Math.max(line / 2, lanes + line / 2);
  if (dot.shape === 'bar') return lanes + line / 2 + dot.size * 0.35;
  return lanes + dot.size / 2;
}

/** The direction of the nearest of a stop's lines at the stop (local east, north), or null. */
function stopTangent(
  stop: PosterStop,
  lines: ReadonlyMap<string, [number, number][] | null>,
): [number, number] | null {
  let best: { distance: number; tangent: [number, number] } | null = null;
  for (const id of stop.routeIds) {
    const line = lines.get(id);
    if (!line) continue;
    const near = nearestOnLine(line, stop.position);
    if (near && (!best || near.distance < best.distance))
      best = { distance: near.distance, tangent: near.tangent };
  }
  return best?.tangent ?? null;
}

/**
 * Where each visible label may go around its stop: the two places the map's automatic placement
 * tries first, which keep the text off the stop's own line (beside the line on either side, or
 * above and below a level one), or the user's offset for a hand-placed label.
 */
export function labelDecorations(poster: Poster, stops: readonly PosterStop[]): FitDecoration[] {
  const size = poster.style.labelSize;
  const h = size * 1.15;
  const gap = size * 0.45;
  const bearing = poster.view.bearing;
  const lines = new Map(poster.routes.map((r) => [r.id, routeLine(r)] as const));
  const out: FitDecoration[] = [];
  for (const stop of stops) {
    const text = stop.label.text.trim();
    if (!stop.label.visible || text.length === 0) continue;
    const w = estimateLabelWidth(text, size);
    const [ox, oy] = stop.label.offset;
    if (ox !== 0 || oy !== 0) {
      const x0 =
        stop.label.anchor === 'start' ? ox : stop.label.anchor === 'end' ? ox - w : ox - w / 2;
      out.push({ at: stop.position, boxes: [{ x0, y0: oy - h / 2, x1: x0 + w, y1: oy + h / 2 }] });
      continue;
    }
    const reach = markerReach(poster, stop);
    const tangent = stopTangent(stop, lines);
    const side = labelSide(tangent ? groundToScreen(tangent[0], tangent[1], bearing) : [0, -1]);
    let boxes: OffsetBox[];
    if (Math.abs(side[0]) < 0.38) {
      const v = reach + gap * 0.6;
      boxes = [
        { x0: -w / 2, y0: -v - h, x1: w / 2, y1: -v },
        { x0: -w / 2, y0: v, x1: w / 2, y1: v + h },
      ];
    } else {
      const d = reach + gap;
      const [sx, sy] = [side[0] * d, side[1] * d];
      boxes = [
        { x0: sx, y0: sy - h / 2, x1: sx + w, y1: sy + h / 2 },
        { x0: -sx - w, y0: -sy - h / 2, x1: -sx, y1: -sy + h / 2 },
      ];
    }
    out.push({ at: stop.position, boxes });
  }
  return out;
}

// --- Orientation ----------------------------------------------------------------------------

export interface OrientationAdvice {
  /** The orientation that shows the routes larger. */
  orientation: Orientation;
  /** How much larger, as a ratio of printed sizes (1.4 = the network prints 40 % bigger). */
  gain: number;
}

/**
 * Whether the other paper orientation would print the routes notably larger (by `threshold`,
 * default 1.25), as fitted: for a wide network on portrait paper, landscape. Null when the
 * current orientation is as good, or there is nothing to fit. Compares printed scale (the
 * fitted zoom times millimetres per poster unit), so A-sizes in both orientations compare fairly.
 */
export function suggestOrientation(
  poster: Poster,
  options: { routeIds?: readonly string[]; layoutId?: string; threshold?: number } = {},
): OrientationAdvice | null {
  if (fitContent(poster, options.routeIds).points.length < 2) return null;
  const current = poster.layout.orientation;
  const other: Orientation = current === 'portrait' ? 'landscape' : 'portrait';
  const printed = (orientation: Orientation): number => {
    const p: Poster = { ...poster, layout: { ...poster.layout, orientation } };
    const view = fitPosterView(p, { routeIds: options.routeIds, layoutId: options.layoutId });
    const mmPerUnit = paperMm(p.layout.paper, orientation).width / 1000;
    return 2 ** view.zoom * mmPerUnit;
  };
  const gain = printed(other) / printed(current);
  return gain >= (options.threshold ?? 1.25)
    ? { orientation: other, gain: Math.round(gain * 100) / 100 }
    : null;
}
