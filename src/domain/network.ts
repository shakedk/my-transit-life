// Network data: the shapes the editor works with, and the interface every data source
// implements. Two providers implement it (phase 2, agent A):
//   - the live one: the browser calls our own /api routes, which call Transitland with the
//     server-only key (src/app/api, src/server);
//   - the bundled sample one: a few small networks shipped with the app, used with no key and
//     in every test.
// The API routes return exactly these shapes, and the browser checks them with these schemas.

import { z } from 'zod';
import type { Bbox } from './area';
import { hexColorSchema, lonLatSchema, multiLineStringSchema } from './geo';
import {
  networkIdSchema,
  routeIdSchema,
  routeOnestopIdSchema,
  stopIdSchema,
  stopOnestopIdSchema,
} from './ids';

/** Where a network's data comes from. */
export const NETWORK_SOURCES = ['transitland', 'sample'] as const;
export const networkSourceSchema = z.enum(NETWORK_SOURCES);
export type NetworkSource = z.infer<typeof networkSourceSchema>;

/** Kinds of vehicle, from GTFS `route_type` (basic and extended codes, see routeModeFromGtfs). */
export const ROUTE_MODES = [
  'tram',
  'subway',
  'rail',
  'bus',
  'coach',
  'trolleybus',
  'ferry',
  'cable-tram',
  'aerial-lift',
  'funicular',
  'monorail',
  'other',
] as const;
export const routeModeSchema = z.enum(ROUTE_MODES);
export type RouteMode = z.infer<typeof routeModeSchema>;

/** Display order of modes in route and system lists: rail first, then road, then the rest. */
export const MODE_ORDER: readonly RouteMode[] = [
  'subway',
  'rail',
  'monorail',
  'tram',
  'cable-tram',
  'trolleybus',
  'bus',
  'coach',
  'ferry',
  'funicular',
  'aerial-lift',
  'other',
];

/** Most results one list call returns (an operator can have hundreds of routes). */
export const MAX_LIST_RESULTS = 2000;
const name = z.string().max(200);

/** A network (a transit operator such as BVG, MTA or TfL). */
export const networkSummarySchema = z.object({
  id: networkIdSchema,
  name,
  /** Short name or abbreviation, such as "BVG", when the operator has one. */
  shortName: name.nullable(),
  /** Where it runs, for display: "Berlin, Germany". */
  place: name.nullable(),
  source: networkSourceSchema,
  /**
   * Credit the data's license requires, shown on the poster (for example the DELFI CC BY 4.0
   * line). Null when none is required.
   */
  attribution: z.string().max(500).nullable(),
  /**
   * May prints made with this data be sold? From the feeds' licenses (commercial use and
   * derived products): `allowed` when every feed says yes, `forbidden` when one says no,
   * `unknown` otherwise. Only a full network answer (getNetwork) has it; search results do not.
   */
  saleUse: z.enum(['allowed', 'forbidden', 'unknown']).optional(),
});
export type NetworkSummary = z.infer<typeof networkSummarySchema>;
export type SaleUse = NonNullable<NetworkSummary['saleUse']>;

/** A route of a network, without its geometry (lists stay small). */
export const routeSummarySchema = z.object({
  /** Unique key within the network (src/domain/ids.ts explains why it is not the Onestop id). */
  id: routeIdSchema,
  /** Transitland's Onestop id, when known. Not unique. */
  onestopId: routeOnestopIdSchema.nullable(),
  networkId: networkIdSchema,
  /** What riders call it: "M10", "U8", "100". May be empty for some feeds. */
  shortName: name,
  /** Its long name: "S+U Hauptbahnhof <> Warschauer Str.". May be empty. */
  longName: name,
  mode: routeModeSchema,
  /** The operator's color for it, when the feed has one. */
  color: hexColorSchema.nullable(),
  textColor: hexColorSchema.nullable(),
});
export type RouteSummary = z.infer<typeof routeSummarySchema>;

/** A route's shape on the map. */
export const routeGeometrySchema = z.object({
  routeId: routeIdSchema,
  geometry: multiLineStringSchema,
});
export type RouteGeometry = z.infer<typeof routeGeometrySchema>;

/**
 * A stop a route serves. Feeds list platforms: a station often has two stops (one per
 * direction) with the same `station` name a few metres apart; the editor merges those.
 */
export const stopSummarySchema = z.object({
  id: stopIdSchema,
  onestopId: stopOnestopIdSchema.nullable(),
  name,
  /** The parent station's name, when the feed has one. */
  station: name.nullable(),
  position: lonLatSchema,
});
export type StopSummary = z.infer<typeof stopSummarySchema>;

// Response bodies of our own /api routes (agent A owns the routes; these are the contract).
export const networkListSchema = z.object({
  networks: z.array(networkSummarySchema).max(MAX_LIST_RESULTS),
});
export const routeListSchema = z.object({
  routes: z.array(routeSummarySchema).max(MAX_LIST_RESULTS),
  /**
   * True when an area was asked for but Transitland was too slow with it (a cold area query can
   * take 40 s), so these are all the network's routes. Do not keep such an answer: the area
   * list is fast once Transitland has it.
   */
  areaIgnored: z.boolean().optional(),
});
export const stopListSchema = z.object({ stops: z.array(stopSummarySchema).max(MAX_LIST_RESULTS) });

/**
 * The credit for Transitland itself, at the end of every live network's attribution. Its terms
 * ask for the name and, in print, the URL of its terms page (https://www.transit.land/terms).
 */
export const TRANSITLAND_CREDIT = 'Via Transitland (transit.land/terms).';

/** What went wrong, in words safe to show a user. Never includes upstream bodies or keys. */
export const NETWORK_ERROR_CODES = [
  'invalid-input', // a bad id or query: fix the request
  'not-found', // no such network, route or stop
  'unavailable', // the live source is off (no key configured): use the sample networks
  'rate-limited', // too many requests: try again later
  'timeout', // the upstream took too long
  'upstream', // the upstream failed or sent something we could not read
] as const;
export type NetworkErrorCode = (typeof NETWORK_ERROR_CODES)[number];

/** The one error type providers throw. `message` is safe to show in the UI. */
export class NetworkError extends Error {
  readonly code: NetworkErrorCode;
  constructor(code: NetworkErrorCode, message: string) {
    super(message);
    this.name = 'NetworkError';
    this.code = code;
  }
}

/** The error body our /api routes send with a non-2xx status. */
export const apiErrorSchema = z.object({
  error: z.object({ code: z.enum(NETWORK_ERROR_CODES), message: z.string().max(300) }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Optional per-call settings. */
export interface CallOptions {
  /** Cancels the call (for example when the user types another letter). */
  signal?: AbortSignal;
}

export interface RouteListOptions extends CallOptions {
  /**
   * Only the routes that run in this area (`west,south,east,north`). Without it, every route of
   * the network: a national operator (Egged) has thousands.
   */
  area?: Bbox | undefined;
}

/**
 * A source of network data. Every method validates its input (ids are Onestop ids) and throws a
 * NetworkError on failure. Results are already checked against the schemas above.
 */
export interface NetworkProvider {
  readonly source: NetworkSource;
  /** Networks whose name matches `search` (case-insensitive). An empty search lists featured ones. */
  listNetworks(search: string, options?: CallOptions): Promise<NetworkSummary[]>;
  /**
   * Every route of a network (in `options.area` only, when given), sorted for display (by mode,
   * then short name), duplicates merged. Colors are often null in feeds: the editor assigns a
   * palette color then.
   */
  listRoutes(networkId: string, options?: RouteListOptions): Promise<RouteSummary[]>;
  /** A route's geometry. */
  getRouteGeometry(routeId: string, options?: CallOptions): Promise<RouteGeometry>;
  /**
   * The stops a route serves, in order along the route (the provider sorts them by projecting
   * onto the route's longest line: feeds return them in id order).
   */
  listStops(routeId: string, options?: CallOptions): Promise<StopSummary[]>;
}

/**
 * The mode for a GTFS `route_type`. Feeds use the basic codes (0–12) or Google's extended codes
 * (100–1700: 700 = bus, 900 = tram, 1000 = water), so both are mapped. Unknown codes are 'other'.
 */
export function routeModeFromGtfs(routeType: number): RouteMode {
  switch (routeType) {
    case 0:
      return 'tram';
    case 1:
      return 'subway';
    case 2:
      return 'rail';
    case 3:
      return 'bus';
    case 4:
      return 'ferry';
    case 5:
      return 'cable-tram';
    case 6:
      return 'aerial-lift';
    case 7:
      return 'funicular';
    case 11:
      return 'trolleybus';
    case 12:
      return 'monorail';
    case 405:
      return 'monorail';
    default:
      break;
  }
  if (!Number.isInteger(routeType)) return 'other';
  if (routeType >= 100 && routeType < 200) return 'rail';
  if (routeType >= 200 && routeType < 300) return 'coach';
  if (routeType >= 400 && routeType < 500) return 'subway';
  if (routeType >= 700 && routeType < 800) return 'bus';
  if (routeType >= 800 && routeType < 900) return 'trolleybus';
  if (routeType >= 900 && routeType < 1000) return 'tram';
  if (routeType >= 1000 && routeType < 1100) return 'ferry';
  if (routeType >= 1200 && routeType < 1300) return 'ferry';
  if (routeType >= 1300 && routeType < 1400) return 'aerial-lift';
  if (routeType >= 1400 && routeType < 1500) return 'funicular';
  return 'other';
}
