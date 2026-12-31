// Place search and the transit systems in a map area: the contracts of /api/places and
// /api/area, and the bounding-box helpers both sides use. Pure zod schemas, no I/O.
//
// The picker (PR 3) works like this: the user searches a place, the poster's map moves to it,
// then the panel lists the systems that run in the visible area, by mode, local ones first.

import { z } from 'zod';
import { lonLatSchema } from './geo';
import { networkIdSchema } from './ids';
import { networkSourceSchema, ROUTE_MODES, routeModeSchema } from './network';

/** A bounding box in degrees: west, south, east, north (GeoJSON order). */
export type Bbox = readonly [west: number, south: number, east: number, north: number];

/** Largest area /api/area accepts, in degrees each way (about a big city). */
export const MAX_AREA_SPAN_DEG = 1;
/** Latitudes /api/area accepts (the web map's limit is about 85.05). */
export const MAX_AREA_LAT = 85;
/** /api/area rounds its box outward to this grid (degrees), for the caches. */
export const AREA_GRID_DEG = 0.01;

const lon = z
  .number()
  .min(-180, 'Longitude must be from -180 to 180')
  .max(180, 'Longitude must be from -180 to 180');
const areaLat = z
  .number()
  .min(-MAX_AREA_LAT, `Latitude must be from -${MAX_AREA_LAT} to ${MAX_AREA_LAT}`)
  .max(MAX_AREA_LAT, `Latitude must be from -${MAX_AREA_LAT} to ${MAX_AREA_LAT}`);

/** A map area for /api/area: in range, not empty, at most MAX_AREA_SPAN_DEG each way. */
export const areaBboxSchema = z
  .tuple([lon, areaLat, lon, areaLat])
  .refine(([west, , east]) => west < east, 'West must be less than east')
  .refine(([, south, , north]) => south < north, 'South must be less than north')
  .refine(
    ([west, south, east, north]) =>
      east - west <= MAX_AREA_SPAN_DEG && north - south <= MAX_AREA_SPAN_DEG,
    `The area is too big: zoom in to at most ${MAX_AREA_SPAN_DEG}° each way`,
  );

/** A place's box (any size), west <= east and south <= north. */
export const placeBboxSchema = z
  .tuple([lon, z.number().min(-90).max(90), lon, z.number().min(-90).max(90)])
  .refine(([w, s, e, n]) => w <= e && s <= n, 'Expected west <= east and south <= north');

const PER_DEG = Math.round(1 / AREA_GRID_DEG);
// Grid steps as whole numbers: 0.29 * 100 is 28.999…, so round away float noise first.
const steps = (value: number) => Math.round(value * PER_DEG * 1e6) / 1e6;
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

/**
 * The box grown outward to the AREA_GRID_DEG grid and clamped to the accepted range. Nearby
 * views then share one cache entry, here and in every cache between us and Transitland.
 */
export function roundBboxOutward([west, south, east, north]: Bbox): Bbox {
  return [
    clamp(Math.floor(steps(west)) / PER_DEG, 180),
    clamp(Math.floor(steps(south)) / PER_DEG, MAX_AREA_LAT),
    clamp(Math.ceil(steps(east)) / PER_DEG, 180),
    clamp(Math.ceil(steps(north)) / PER_DEG, MAX_AREA_LAT),
  ];
}

/** "13.35,52.49,13.45,52.54": a rounded box as text, for cache keys and URLs. */
export function formatBbox(bbox: Bbox): string {
  return bbox.map((value) => value.toFixed(2)).join(',');
}

/** formatBbox's text back as a box. */
export function parseBboxKey(text: string): Bbox {
  const [west = 0, south = 0, east = 0, north = 0] = text.split(',').map(Number);
  return [west, south, east, north];
}

// --- /api/area ---------------------------------------------------------------------------------

/**
 * How far a system runs: within a city, across a region, or across countries. Lists show local
 * systems first and fold the long-distance ones (the rule: transitland/area.ts).
 */
export const SYSTEM_SCOPES = ['local', 'regional', 'long-distance'] as const;
export const systemScopeSchema = z.enum(SYSTEM_SCOPES);
export type SystemScope = z.infer<typeof systemScopeSchema>;

/** Most systems one area lists. */
export const MAX_AREA_SYSTEMS = 40;

const name = z.string().max(200);

/** A transit system (a Transitland operator, or a sample network) that runs in the area. */
export const areaSystemSchema = z.object({
  /** /api/area sends only 'transitland'; the sample provider answers 'sample'. */
  source: networkSourceSchema,
  /** Its network id: open it with listRoutes. */
  id: networkIdSchema,
  name,
  shortName: name.nullable(),
  /** The modes it runs, in display order, each once. Never empty. */
  modes: z.array(routeModeSchema).min(1).max(ROUTE_MODES.length),
  scope: systemScopeSchema,
  /** Where it runs, for display: "Berlin, Germany". */
  place: name.nullable(),
});
export type AreaSystem = z.infer<typeof areaSystemSchema>;

/** GET /api/area's body: local systems first, then regional, then long-distance. */
export const areaSystemListSchema = z.object({
  systems: z.array(areaSystemSchema).max(MAX_AREA_SYSTEMS),
});

// --- /api/places -------------------------------------------------------------------------------

/** The kinds of place the picker offers (no streets, buildings or postcodes). */
export const PLACE_KINDS = ['city', 'town', 'district', 'neighbourhood', 'region'] as const;
export const placeKindSchema = z.enum(PLACE_KINDS);
export type PlaceKind = z.infer<typeof placeKindSchema>;

/** Most places one search returns. */
export const MAX_PLACES = 6;

/**
 * Place search ranks places near this point first (the poster map's center). It is rounded to
 * NEAR_GRID_DEG, so the cache is shared by nearby views and the exact view never leaves the
 * browser.
 */
export const NEAR_GRID_DEG = 0.5;

const toNearGrid = (v: number): number => Math.round(v / NEAR_GRID_DEG) * NEAR_GRID_DEG;

/** A point rounded to the place search's grid (longitude wrapped to −180…180, latitude ±85). */
export function roundNear(point: readonly [number, number]): [number, number] {
  const wrapped = toNearGrid(((((point[0] + 180) % 360) + 360) % 360) - 180);
  return [wrapped === -180 ? 180 : wrapped, Math.max(-85, Math.min(85, toNearGrid(point[1])))];
}

/** "lon,lat", the /api/places `near` parameter. */
export function formatNear(near: readonly [number, number]): string {
  return `${near[0]},${near[1]}`;
}

/** The point in a formatNear string, or null. */
export function parseNear(text: string): [number, number] | null {
  const [x, y, ...rest] = text.split(',').map(Number);
  if (rest.length > 0 || x === undefined || y === undefined) return null;
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

/** The credit place search must show (Geoapify's free plan asks for it, and OSM's). */
export const PLACES_ATTRIBUTION = 'Powered by Geoapify · © OpenStreetMap contributors';

export const placeSchema = z.object({
  /** "Kreuzberg". */
  name,
  /** "Neighbourhood · Berlin, Germany". */
  detail: name,
  kind: placeKindSchema,
  center: lonLatSchema,
  /** The place's extent, when known: move the map to fit it. */
  bbox: placeBboxSchema.nullable(),
});
export type Place = z.infer<typeof placeSchema>;

/** GET /api/places's body. Show `attribution` with the results. */
export const placeListSchema = z.object({
  places: z.array(placeSchema).max(MAX_PLACES),
  attribution: z.string().max(200),
});
export type PlaceList = z.infer<typeof placeListSchema>;
