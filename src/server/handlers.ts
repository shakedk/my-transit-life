// The /api route handlers' logic (src/app/api/*/route.ts only wire these to the shared context).
// Query parameters, all required unless in [brackets], nothing else accepted:
//   GET /api/status                    → { live, clientLimits } (a Transitland key? per-client
//                                         limits? false only on the development server)
//   GET /api/networks?search=<text>    → networkListSchema  (2 to 64 characters)
//   GET /api/network?id=<o-…>          → { network, attributionComplete } (the license credit)
//   GET /api/routes?network=<o-…>      → routeListSchema
//   GET /api/route-geometry?route=<n>  → routeGeometrySchema (n: Transitland's numeric id)
//   GET /api/stops?route=<n>           → stopListSchema      (in order along the route)
//   GET /api/area?bbox=<w,s,e,n>       → areaSystemListSchema (degrees, at most 1° each way)
//   GET /api/places?text=<t>[&lang=<l>][&near=<lon,lat>] → placeListSchema    (2 to 80 characters; Geoapify; near ranks closer places first)

import { z } from 'zod';
import {
  areaBboxSchema,
  areaSystemListSchema,
  placeListSchema,
  PLACES_ATTRIBUTION,
  roundBboxOutward,
} from '@/domain/area';
import { networkIdSchema } from '@/domain/ids';
import {
  networkListSchema,
  networkSummarySchema,
  routeGeometrySchema,
  routeListSchema,
  stopListSchema,
} from '@/domain/network';
import { GEOAPIFY, RESOURCE_POLICY, runApiRoute, TRANSITLAND, type ApiContext } from './api';
import type { NetworkDetail } from './transitland/service';

/** Live route keys are Transitland's numeric ids. */
export const liveRouteIdSchema = z
  .string()
  .regex(/^[0-9]{1,15}$/u, 'Expected a Transitland route id (digits)');

/** A search: 2 to 64 characters of text (letters of any script, digits, punctuation, spaces). */
export const searchSchema = z
  .string()
  .trim()
  .min(2, 'Type at least 2 characters')
  .max(64, 'Search for at most 64 characters')
  .regex(/^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u, 'Search contains characters we do not accept');

const degrees = String.raw`-?\d{1,3}(?:\.\d{1,12})?`;

/**
 * A map area, `west,south,east,north` in degrees (areaBboxSchema), rounded outward to the
 * 0.01° grid so nearby views share one cache entry and one upstream call.
 */
export const bboxParamSchema = z
  .string()
  .max(120)
  .regex(
    new RegExp(`^${degrees}(?:,${degrees}){3}$`, 'u'),
    'Expected west,south,east,north in degrees',
  )
  .transform((text) => text.split(',').map(Number))
  .pipe(areaBboxSchema)
  .transform(roundBboxOutward);

/** A place search: 2 to 80 characters once trimmed and spaces collapsed (as searchSchema). */
export const placeTextSchema = z
  .string()
  .max(400, 'Search for at most 80 characters')
  .transform((text) => text.replaceAll(/\s+/gu, ' ').trim())
  .pipe(
    z
      .string()
      .min(2, 'Type at least 2 characters')
      .max(80, 'Search for at most 80 characters')
      .regex(
        /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u,
        'Search contains characters we do not accept',
      ),
  );

/** The language for place names: a 2-letter ISO 639-1 code in lower case. */
export const langSchema = z.string().regex(/^[a-z]{2}$/u, 'Expected a 2-letter language code');

export const statusSchema = z.object({ live: z.boolean(), clientLimits: z.boolean() });

/**
 * One network. `attributionComplete: false` means its credit may lack what a license asks for
 * (a license could not be read): the credit then says to check the license, and nobody may keep
 * the answer (no-store), so the next ask can fix it.
 */
export const networkResponseSchema = z.object({
  network: networkSummarySchema,
  attributionComplete: z.boolean(),
});

/** Seconds a shared cache may keep each kind of answer. */
export const CACHE_SECONDS = {
  search: 3600,
  network: 86_400,
  routes: 6 * 3600,
  route: 86_400,
  area: 86_400,
  places: 86_400,
} as const;

export function handleStatus(context: ApiContext): Response {
  return Response.json(
    { live: context.service !== null, clientLimits: context.limiter !== null },
    { headers: { 'cache-control': 'no-store', ...RESOURCE_POLICY } },
  );
}

export function handleNetworks(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    source: TRANSITLAND,
    query: z.strictObject({ search: searchSchema }),
    body: networkListSchema,
    cacheSeconds: CACHE_SECONDS.search,
    load: (service, { search }, call) => service.searchNetworks(search, call),
    toBody: (networks) => ({ networks }),
  });
}

export function handleNetwork(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    source: TRANSITLAND,
    query: z.strictObject({ id: networkIdSchema }),
    body: networkResponseSchema,
    cacheSeconds: (detail: NetworkDetail) =>
      detail.attributionComplete ? CACHE_SECONDS.network : 0,
    load: (service, { id }, call) => service.getNetwork(id, call),
    toBody: (detail) => detail,
  });
}

export function handleRoutes(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    source: TRANSITLAND,
    // `bbox`: only the routes that run in this area (a national operator lists thousands).
    query: z.strictObject({ network: networkIdSchema, bbox: bboxParamSchema.optional() }),
    body: routeListSchema,
    // An answer that ignored the area (Transitland was slow) is not kept anywhere.
    cacheSeconds: (list: { areaIgnored: boolean }) => (list.areaIgnored ? 0 : CACHE_SECONDS.routes),
    load: async (service, { network, bbox }, call) =>
      bbox
        ? service.listAreaRoutes(network, call, bbox)
        : { routes: await service.listRoutes(network, call), areaIgnored: false },
    toBody: ({ routes, areaIgnored }) => (areaIgnored ? { routes, areaIgnored } : { routes }),
  });
}

export function handleRouteGeometry(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    source: TRANSITLAND,
    query: z.strictObject({ route: liveRouteIdSchema }),
    body: routeGeometrySchema,
    cacheSeconds: CACHE_SECONDS.route,
    load: (service, { route }, call) => service.getRouteGeometry(route, call),
    toBody: (geometry) => geometry,
  });
}

export function handleStops(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    source: TRANSITLAND,
    query: z.strictObject({ route: liveRouteIdSchema }),
    body: stopListSchema,
    cacheSeconds: CACHE_SECONDS.route,
    load: (service, { route }, call) => service.listStops(route, call),
    toBody: (stops) => ({ stops }),
  });
}

export function handleArea(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    source: TRANSITLAND,
    query: z.strictObject({ bbox: bboxParamSchema }),
    body: areaSystemListSchema,
    cacheSeconds: CACHE_SECONDS.area,
    load: (service, { bbox }, call) => service.listAreaSystems(bbox, call),
    toBody: (systems) => ({ systems }),
  });
}

/** `near=lon,lat`: two numbers, longitude −180…180, latitude −90…90. */
const nearParamSchema = z
  .string()
  .max(40)
  .transform((value, ctx): [number, number] => {
    const parts = value.split(',');
    const [lon, lat] = parts.map(Number);
    if (
      parts.length !== 2 ||
      lon === undefined ||
      lat === undefined ||
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      Math.abs(lon) > 180 ||
      Math.abs(lat) > 90
    ) {
      ctx.addIssue({ code: 'custom', message: 'near must be lon,lat' });
      return z.NEVER;
    }
    return [lon, lat];
  });

export function handlePlaces(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    source: GEOAPIFY,
    query: z.strictObject({
      text: placeTextSchema,
      lang: langSchema.optional(),
      near: nearParamSchema.optional(),
    }),
    body: placeListSchema,
    cacheSeconds: CACHE_SECONDS.places,
    load: (places, { text, lang, near }, call) =>
      places.searchPlaces(text, lang ?? null, call, near ?? null),
    toBody: (places) => ({ places, attribution: PLACES_ATTRIBUTION }),
  });
}
