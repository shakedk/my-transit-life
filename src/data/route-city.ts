// A route's cities, for the route list. Transitland has no city per route, but Israeli feeds
// (all from the Ministry of Transport's GTFS, such as Dan, o-sv8y-דן) write both ends of a route,
// with their cities, into route_long_name:
//
//   <origin stop>-<origin city><-><destination stop>-<destination city>-<direction code>
//   אזור התעשייה-בני ברק<->אהרונוביץ/השלושה-בני ברק-10
//
// Pure functions. Any other name (BVG's "U2", an empty one) has no cities, and the route list
// shows it as before. A generic city for other feeds is tech debt (docs/v2/notes).

import type { RouteSummary } from '@/domain/network';

/** A route as the route list gets it: its summary, plus its ends when its name says them. */
export interface ListedRoute extends RouteSummary {
  /**
   * Where it runs, ready to show: "בני ברק" when both ends are in one city, "פתח תקוה → בת ים"
   * when they are not. Missing when the name does not follow the pattern.
   */
  city?: string;
  /** Its two end stops without their cities: "אזור התעשייה ↔ אהרונוביץ/השלושה". Missing likewise. */
  endpoints?: string;
}

export interface RouteEnds {
  city: string;
  endpoints: string;
}

/** Splits "<stop>-<city>" at its last hyphen; null when either part is empty. */
function stopAndCity(side: string): { stop: string; city: string } | null {
  const hyphen = side.lastIndexOf('-');
  if (hyphen < 0) return null;
  const stop = side.slice(0, hyphen).trim();
  const city = side.slice(hyphen + 1).trim();
  return stop && city ? { stop, city } : null;
}

/**
 * The cities and end stops in an Israeli route_long_name, or null when `longName` does not follow
 * the pattern exactly: two sides around one "<->", each "<stop>-<city>", and the destination
 * side ending in "-<digits>" (the direction code, dropped first). A stop name may itself hold
 * hyphens: the city is always after the side's last hyphen.
 */
export function routeEnds(longName: string): RouteEnds | null {
  const sides = longName.split('<->');
  if (sides.length !== 2) return null;
  const code = /-\s*\d+\s*$/u.exec(sides[1]!);
  if (!code) return null;
  const origin = stopAndCity(sides[0]!);
  const destination = stopAndCity(sides[1]!.slice(0, code.index));
  if (!origin || !destination) return null;
  return {
    city: origin.city === destination.city ? origin.city : `${origin.city} → ${destination.city}`,
    endpoints: `${origin.stop} ↔ ${destination.stop}`,
  };
}

/** `route` with its city and end stops when its long name has them (routeEnds). */
export function withRouteEnds(route: RouteSummary): ListedRoute {
  const ends = routeEnds(route.longName);
  return ends ? { ...route, ...ends } : route;
}
