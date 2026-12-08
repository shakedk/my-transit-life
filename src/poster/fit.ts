// "Fit to routes": the map view that shows some of the poster's routes (or all of them) inside
// the layout's map box, with room for labels. The editor calls it and stores the result with
// update(); it reads nothing but the poster, so it is a pure function.

import { posterUnits } from '@/domain/paper';
import type { Poster, PosterView } from '@/domain/poster';
import { routeLine } from '@/map/braid-input';
import { fitView } from '@/map/view';
import { resolveBox } from './compute-frame';
import { layoutSpecFor } from './layouts';

export interface FitOptions {
  /** Routes to fit; all of the poster's routes when left out or empty. */
  routeIds?: readonly string[] | undefined;
  /** A layout not in the schema yet (as PosterView's layoutOverride). */
  layoutId?: string | undefined;
  /** Space around the routes, in poster units (default: about 8% of the map's shorter side). */
  padding?: number | undefined;
}

/** The map box of the poster's layout, in poster units. */
export function mapBox(poster: Poster, layoutId?: string): { width: number; height: number } {
  const size = posterUnits(poster.layout.paper, poster.layout.orientation);
  const spec = layoutSpecFor(layoutId ?? poster.layout.id);
  const rect = resolveBox(spec.regions[poster.layout.orientation].map.box, size);
  return { width: rect.width, height: rect.height };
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
  const padding = options.padding ?? Math.max(30, Math.min(box.width, box.height) * 0.08);
  return fitView(points, box, { padding, bearing: poster.view.bearing }) ?? poster.view;
}
