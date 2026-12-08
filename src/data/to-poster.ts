// Agent A (data) owns this file. PLACEHOLDER: replace the bodies, keep the exported signatures.
//
// Turns provider data into poster pieces. The real version assigns a palette color when the feed
// has none, merges a station's platform pairs into one stop, and places labels.

import type { HexColor } from '@/domain/geo';
import type { RouteGeometry, RouteSummary, StopSummary } from '@/domain/network';
import type { PosterRoute, PosterStop } from '@/domain/poster';

/** A poster route from a route and its geometry. `color` is used when the feed has none. */
export function toPosterRoute(
  route: RouteSummary,
  geometry: RouteGeometry,
  color: HexColor,
): PosterRoute {
  return {
    id: route.id,
    onestopId: route.onestopId,
    shortName: route.shortName,
    name: route.longName,
    mode: route.mode,
    color: route.color ?? color,
    geometry: geometry.geometry,
  };
}

/** Poster stops for a route's stops (in route order), each served by `routeId`. */
export function toPosterStops(stops: readonly StopSummary[], routeId: string): PosterStop[] {
  return stops.map((stop) => ({
    id: stop.id,
    name: stop.name,
    position: stop.position,
    routeIds: [routeId],
    dot: null,
    label: { text: stop.station ?? stop.name, visible: true, offset: [12, 0], anchor: 'start' },
  }));
}
