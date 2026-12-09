// What the Routes step's list shows for a network's route. The data layer adds two optional
// fields to the summaries it lists (`ListedRoute` in @/data/provider: parsed from Israeli route
// names, undefined for other feeds):
//   - `endpoints`: the cleaned "origin ↔ destination", shown instead of the raw long name;
//   - `city`: where the route runs ("בני ברק", "פתח תקוה → בת ים"), shown beside the mode.
// They are read defensively here, so a summary without them shows as before.

import type { RouteSummary } from '@/domain/network';
import { MODE_LABELS } from './modes';

/** A route's optional text field, trimmed, or null when it is missing or empty. */
function optionalText(route: RouteSummary, key: 'city' | 'endpoints'): string | null {
  if (!(key in route)) return null;
  const value: unknown = Reflect.get(route, key);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** The route's city (or cities), when the data layer knows it. */
export function routeCity(route: RouteSummary): string | null {
  return optionalText(route, 'city');
}

/** The row's title: the cleaned endpoints, else the long name, else "Bus 100". */
export function routeTitle(route: RouteSummary): string {
  return (
    optionalText(route, 'endpoints') ??
    (route.longName || `${MODE_LABELS[route.mode]} ${route.shortName}`)
  );
}

/** True when the title already says the mode (no long name), so the detail line would repeat it. */
export function titleIsMode(route: RouteSummary): boolean {
  return optionalText(route, 'endpoints') === null && !route.longName;
}

/** The list filter: the number, the names (raw and cleaned) and the city. */
export function routeMatches(route: RouteSummary, query: string): boolean {
  if (!query) return true;
  const q = query.toLocaleLowerCase();
  return [route.shortName, route.longName, optionalText(route, 'endpoints'), routeCity(route)].some(
    (text) => text?.toLocaleLowerCase().includes(q) ?? false,
  );
}

/** The ids the data layer says are off the route's drawn line (`offLineStopIds`), if any. */
export function offLineStopIdsOf(loaded: object): string[] {
  if (!('offLineStopIds' in loaded)) return [];
  const ids: unknown = loaded.offLineStopIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}
