// Transitland operators in a map area → the systems the picker lists (src/domain/area.ts). Pure
// functions, no I/O.
//
// What the raw data looks like (fixtures/operators_bbox_berlin_mitte.json, recorded
// 2026-12-29): `/operators?bbox=` returns every operator with an agency whose service area
// touches the box. For central Berlin that is 33: BVG and S-Bahn Berlin, regional rail (DB Regio
// Nordost, ODEG, NEB) and many long-distance ones (DB Fernverkehr, ÖBB, SNCF, SBB, PKP, several
// Flixbus records). Each agency has `route_types` (often extended: 400 U-Bahn, 109 S-Bahn, 700
// bus), `route_types_basic`, a Polygon `geometry` (its service area) and `places`.
//
// The scope rule. The span is the larger side, in km, of the box around all of an operator's
// agency service areas:
//   - long-distance  span > REGIONAL_MAX_KM, or span > LOCAL_MAX_KM and it runs a long-distance
//                    route type (LONG_DISTANCE_ROUTE_TYPES: high-speed, long-distance or sleeper
//                    rail, coaches)
//   - local          span <= LOCAL_MAX_KM
//   - regional       everything else, and operators with no service area
// Berlin: BVG (about 45 km), S-Bahn Berlin (57 km) are local; NEB (118 km), DB Regio Nordost
// (368 km) are regional; DB Fernverkehr, FlixTrain, ÖBB, Flixbus are long-distance.
//
// The sort: local, then regional, then long-distance. Within a scope, the system whose service
// area covers more of the view first (in steps of 10 %), then by name.

import { type AreaSystem, type Bbox, MAX_AREA_SYSTEMS, type SystemScope } from '@/domain/area';
import { MODE_ORDER, routeModeFromGtfs, type RouteMode } from '@/domain/network';
import { toNetworkSummary } from './normalize';
import type { RawOperator } from './schemas';

/** Largest span (km) of a local system: a city and its suburbs. */
export const LOCAL_MAX_KM = 100;
/** Largest span (km) of a regional system: a state or a metropolitan region. */
export const REGIONAL_MAX_KM = 500;

/**
 * Extended GTFS route types that mean long-distance: 101 high-speed rail, 102 long-distance
 * rail, 105 sleeper rail, 200 coach, 201 international coach, 202 national coach.
 */
export const LONG_DISTANCE_ROUTE_TYPES: ReadonlySet<number> = new Set([
  101, 102, 105, 200, 201, 202,
]);

/** Most positions read from one operator's service areas (the rest are skipped). */
const MAX_POSITIONS = 50_000;

const SCOPE_ORDER: readonly SystemScope[] = ['local', 'regional', 'long-distance'];
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Every [lon, lat] in a Polygon's or MultiPolygon's rings, up to `budget.left` of them. */
function* positions(geometry: unknown, budget: { left: number }): Generator<[number, number]> {
  if (typeof geometry !== 'object' || geometry === null) return;
  const { type, coordinates } = geometry as { type?: unknown; coordinates?: unknown };
  if (!Array.isArray(coordinates)) return;
  let polygons: unknown[];
  if (type === 'Polygon') polygons = [coordinates];
  else if (type === 'MultiPolygon') polygons = coordinates;
  else return;
  for (const polygon of polygons) {
    if (!Array.isArray(polygon)) continue;
    for (const ring of polygon) {
      if (!Array.isArray(ring)) continue;
      for (const point of ring) {
        if (budget.left <= 0) return;
        budget.left -= 1;
        if (!Array.isArray(point)) continue;
        const [x, y] = point as unknown[];
        if (typeof x !== 'number' || typeof y !== 'number') continue;
        if (!(Math.abs(x) <= 180 && Math.abs(y) <= 90)) continue;
        yield [x, y];
      }
    }
  }
}

/** The box around all of an operator's agency service areas, or null when none is usable. */
export function serviceArea(operator: RawOperator): Bbox | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const budget = { left: MAX_POSITIONS };
  for (const agency of operator.agencies ?? []) {
    for (const [x, y] of positions(agency.geometry, budget)) {
      west = Math.min(west, x);
      east = Math.max(east, x);
      south = Math.min(south, y);
      north = Math.max(north, y);
    }
  }
  return west <= east ? [west, south, east, north] : null;
}

/** The larger side of a box, in km (east–west measured at its middle latitude). */
export function spanKm([west, south, east, north]: Bbox): number {
  const midLat = ((south + north) / 2) * (Math.PI / 180);
  const width = (east - west) * 111.32 * Math.cos(midLat);
  const height = (north - south) * 110.57;
  return Math.max(width, height);
}

function routeTypes(operator: RawOperator, basic: boolean): number[] {
  return (operator.agencies ?? []).flatMap(
    (agency) => (basic ? agency.route_types_basic : agency.route_types) ?? [],
  );
}

/**
 * The modes an operator runs, in display order, each once: from its agencies' route types, else
 * their basic route types. 'other' only when nothing else is known; empty when nothing is.
 */
export function systemModes(operator: RawOperator): RouteMode[] {
  let types = routeTypes(operator, false);
  if (types.length === 0) types = routeTypes(operator, true);
  const modes = new Set(types.map(routeModeFromGtfs));
  if (modes.size > 1) modes.delete('other');
  return MODE_ORDER.filter((mode) => modes.has(mode));
}

/** Local, regional or long-distance (the rule at the top of this file). */
export function systemScope(operator: RawOperator, area = serviceArea(operator)): SystemScope {
  const span = area ? spanKm(area) : null;
  const longDistanceTypes = routeTypes(operator, false).some((t) =>
    LONG_DISTANCE_ROUTE_TYPES.has(t),
  );
  if (span === null) return 'regional';
  if (span > REGIONAL_MAX_KM || (span > LOCAL_MAX_KM && longDistanceTypes)) {
    return 'long-distance';
  }
  return span <= LOCAL_MAX_KM ? 'local' : 'regional';
}

/** The share (0 to 1) of `view` inside `area`; 0 when `area` is unknown. */
export function coverage(view: Bbox, area: Bbox | null): number {
  if (!area) return 0;
  const width = Math.min(view[2], area[2]) - Math.max(view[0], area[0]);
  const height = Math.min(view[3], area[3]) - Math.max(view[1], area[1]);
  const viewArea = (view[2] - view[0]) * (view[3] - view[1]);
  if (width <= 0 || height <= 0 || viewArea <= 0) return 0;
  return Math.min(1, (width * height) / viewArea);
}

/**
 * The systems for the area `view`: valid operators with at least one mode, each once, sorted
 * (the rule at the top of this file), at most MAX_AREA_SYSTEMS.
 */
export function toAreaSystems(operators: readonly RawOperator[], view: Bbox): AreaSystem[] {
  const seen = new Set<string>();
  const ranked: { system: AreaSystem; cover: number }[] = [];
  for (const operator of operators) {
    const summary = toNetworkSummary(operator);
    if (!summary || seen.has(summary.id)) continue;
    const modes = systemModes(operator);
    if (modes.length === 0) continue;
    seen.add(summary.id);
    const area = serviceArea(operator);
    ranked.push({
      system: {
        source: 'transitland',
        id: summary.id,
        name: summary.name,
        shortName: summary.shortName,
        modes,
        scope: systemScope(operator, area),
        place: summary.place,
      },
      cover: Math.round(coverage(view, area) * 10),
    });
  }
  return ranked
    .toSorted(
      (a, b) =>
        SCOPE_ORDER.indexOf(a.system.scope) - SCOPE_ORDER.indexOf(b.system.scope) ||
        b.cover - a.cover ||
        collator.compare(a.system.name, b.system.name) ||
        collator.compare(a.system.id, b.system.id),
    )
    .slice(0, MAX_AREA_SYSTEMS)
    .map(({ system }) => system);
}
