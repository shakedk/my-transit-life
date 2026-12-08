// "Fit to routes": the map view that shows some of the poster's routes (or all of them) inside
// the layout's map box, with room for labels. The editor calls it and stores the result with
// update(); it reads nothing but the poster, so it is a pure function.

import { posterUnits } from '@/domain/paper';
import type { Poster, PosterView } from '@/domain/poster';
import { routeLine } from '@/map/braid-input';
import { fitView, type Padding } from '@/map/view';
import { resolveBox } from './compute-frame';
import { layoutSpecFor } from './layouts';

export interface FitOptions {
  /** Routes to fit; all of the poster's routes when left out or empty. */
  routeIds?: readonly string[] | undefined;
  /** Another layout than the document's (as PosterView's layoutOverride). */
  layoutId?: string | undefined;
  /** Space around the routes, in poster units (default: room for labels and cards, below). */
  padding?: Padding | undefined;
}

/** The map box of the poster's layout, in poster units. */
export function mapBox(poster: Poster, layoutId?: string): { width: number; height: number } {
  const size = posterUnits(poster.layout.paper, poster.layout.orientation);
  const spec = layoutSpecFor(layoutId ?? poster.layout.id);
  const rect = resolveBox(spec.regions[poster.layout.orientation].map.box, size);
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

/**
 * The view that fits the chosen routes (their drawn lines; their stops when they have none) in
 * the map box, keeping the bearing. The current view when there is nothing to fit.
 */
export function fitPosterView(poster: Poster, options: FitOptions = {}): PosterView {
  const wanted = options.routeIds && options.routeIds.length > 0 ? new Set(options.routeIds) : null;
  const routes = wanted ? poster.routes.filter((r) => wanted.has(r.id)) : poster.routes;
  const points: [number, number][] = [];
  for (const route of routes) points.push(...(routeLine(route) ?? []));
  if (points.length === 0) {
    const routeIds = new Set(routes.map((r) => r.id));
    for (const stop of poster.stops) {
      if (!wanted || stop.routeIds.some((id) => routeIds.has(id))) points.push(stop.position);
    }
  }
  const box = mapBox(poster, options.layoutId);
  const padding =
    options.padding ?? labelPadding(poster, routes, box, coveredEdges(poster, options.layoutId));
  return fitView(points, box, { padding, bearing: poster.view.bearing }) ?? poster.view;
}

/**
 * Padding that leaves room for labels: automatic labels prefer the right of a line (or above a
 * level one), so the right side gets about half a typical label (a label that does not fit there
 * moves to the left of its stop), the left a little, and the top a line of text. Generous padding
 * left posters looking zoomed out, so it stays modest.
 */
export function labelPadding(
  poster: Poster,
  routes: Poster['routes'],
  box: { width: number; height: number },
  covered: { top: number; bottom: number } = { top: 0, bottom: 0 },
): Padding {
  const base = Math.max(20, Math.min(box.width, box.height) * 0.05);
  const routeIds = new Set(routes.map((r) => r.id));
  const lengths = poster.stops
    .filter((s) => s.label.visible && s.routeIds.some((id) => routeIds.has(id)))
    .map((s) => s.label.text.trim().length)
    .filter((n) => n > 0)
    .toSorted((a, b) => a - b);
  const size = poster.style.labelSize;
  const typical = (lengths[Math.floor(lengths.length * 0.75)] ?? 0) * size * 0.55;
  const hasLabels = lengths.length > 0;
  return {
    top: base + covered.top + (hasLabels ? size * 1.2 : 0),
    right: base + (hasLabels ? Math.min(box.width * 0.14, typical * 0.5 + size) : 0),
    bottom: base + covered.bottom + (hasLabels ? size * 0.5 : 0),
    left: base + (hasLabels ? Math.min(box.width * 0.05, typical * 0.15) : 0),
  };
}
