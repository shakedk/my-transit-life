// The /api route handlers' logic (src/app/api/*/route.ts only wire these to the shared context).
// Query parameters, all required, nothing else accepted:
//   GET /api/status                    → { live: boolean }  (is a Transitland key configured)
//   GET /api/networks?search=<text>    → networkListSchema  (2 to 64 characters)
//   GET /api/network?id=<o-…>          → { network }        (with the license attribution)
//   GET /api/routes?network=<o-…>      → routeListSchema
//   GET /api/route-geometry?route=<n>  → routeGeometrySchema (n: Transitland's numeric id)
//   GET /api/stops?route=<n>           → stopListSchema      (in order along the route)

import { z } from 'zod';
import { networkIdSchema } from '@/domain/ids';
import {
  networkListSchema,
  networkSummarySchema,
  routeGeometrySchema,
  routeListSchema,
  stopListSchema,
} from '@/domain/network';
import { runApiRoute, type ApiContext } from './api';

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

export const statusSchema = z.object({ live: z.boolean() });
export const networkResponseSchema = z.object({ network: networkSummarySchema });

/** Seconds a shared cache may keep each kind of answer. */
export const CACHE_SECONDS = {
  search: 3600,
  network: 86_400,
  routes: 6 * 3600,
  route: 86_400,
} as const;

export function handleStatus(context: ApiContext): Response {
  return Response.json(
    { live: context.service !== null },
    { headers: { 'cache-control': 'no-store' } },
  );
}

export function handleNetworks(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    query: z.strictObject({ search: searchSchema }),
    body: networkListSchema,
    cacheSeconds: CACHE_SECONDS.search,
    run: async (service, { search }) => ({ networks: await service.searchNetworks(search) }),
  });
}

export function handleNetwork(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    query: z.strictObject({ id: networkIdSchema }),
    body: networkResponseSchema,
    cacheSeconds: CACHE_SECONDS.network,
    run: async (service, { id }) => ({ network: await service.getNetwork(id) }),
  });
}

export function handleRoutes(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    query: z.strictObject({ network: networkIdSchema }),
    body: routeListSchema,
    cacheSeconds: CACHE_SECONDS.routes,
    run: async (service, { network }) => ({ routes: await service.listRoutes(network) }),
  });
}

export function handleRouteGeometry(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    query: z.strictObject({ route: liveRouteIdSchema }),
    body: routeGeometrySchema,
    cacheSeconds: CACHE_SECONDS.route,
    run: (service, { route }) => service.getRouteGeometry(route),
  });
}

export function handleStops(request: Request, context: ApiContext): Promise<Response> {
  return runApiRoute(request, context, {
    query: z.strictObject({ route: liveRouteIdSchema }),
    body: stopListSchema,
    cacheSeconds: CACHE_SECONDS.route,
    run: async (service, { route }) => ({ stops: await service.listStops(route) }),
  });
}
