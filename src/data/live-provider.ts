// The live provider: Transitland data through our own /api routes (the browser never sees the
// key). Every answer is checked against the contract's schemas, every failure becomes a
// NetworkError with a message safe to show. An aborted call rejects with the AbortError.

import { z } from 'zod';
import { networkIdSchema } from '@/domain/ids';
import {
  apiErrorSchema,
  NetworkError,
  networkListSchema,
  networkSummarySchema,
  routeGeometrySchema,
  routeListSchema,
  stopListSchema,
  type CallOptions,
  type NetworkErrorCode,
  type NetworkProvider,
  type NetworkSummary,
  type RouteGeometry,
  type RouteSummary,
  type StopSummary,
} from '@/domain/network';
import { BoundedMap } from './bounded-map';

/** Live route keys are Transitland's numeric ids. */
export const LIVE_ROUTE_ID = /^[0-9]{1,15}$/u;
/** Searches shorter than this are not sent (the server refuses them). */
export const MIN_SEARCH_LENGTH = 2;
export const MAX_SEARCH_LENGTH = 64;

export interface LiveProvider extends NetworkProvider {
  readonly source: 'transitland';
  /** One network, with the credit its feeds' licenses ask for (search results carry a generic one). */
  getNetwork(networkId: string, options?: CallOptions): Promise<NetworkSummary>;
  /** Whether the server has a Transitland key. Asked once per page; false on any failure. */
  isAvailable(options?: CallOptions): Promise<boolean>;
}

export interface LiveProviderOptions {
  fetch?: typeof fetch;
  /** Prefix for our API (default: same origin). */
  baseUrl?: string;
}

const STATUS_CODES: Readonly<Record<number, NetworkErrorCode>> = {
  400: 'invalid-input',
  404: 'not-found',
  429: 'rate-limited',
  503: 'unavailable',
  504: 'timeout',
};

const statusSchema = z.object({ live: z.boolean() });
const networkResponseSchema = z.object({ network: networkSummarySchema });

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function checkNetworkId(networkId: string): void {
  if (!networkIdSchema.safeParse(networkId).success) {
    throw new NetworkError('invalid-input', 'Not a valid network id.');
  }
}

function checkRouteId(routeId: string): void {
  if (!LIVE_ROUTE_ID.test(routeId)) {
    throw new NetworkError('invalid-input', 'Not a valid live route id.');
  }
}

export function createLiveProvider(settings: LiveProviderOptions = {}): LiveProvider {
  const fetchImpl = settings.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const base = settings.baseUrl ?? '';
  let available: Promise<boolean> | undefined;
  // Finished answers, so picking a network or route again costs nothing (on top of the browser's
  // HTTP cache, which the API's Cache-Control headers allow). Requests in flight are not shared:
  // each caller can cancel its own.
  const networks = new BoundedMap<NetworkSummary>(50);
  const routeLists = new BoundedMap<RouteSummary[]>(10);
  const geometries = new BoundedMap<RouteGeometry>(100);
  const stopLists = new BoundedMap<StopSummary[]>(100);

  /** GETs one of our API routes and checks the answer against `schema`. */
  async function get<T>(
    path: string,
    params: Record<string, string>,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const query = new URLSearchParams(params).toString();
    const url = `${base}${path}${query ? `?${query}` : ''}`;
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (signal?.aborted || isAbort(error)) throw error;
      throw new NetworkError('upstream', 'Could not reach the server. Check your connection.');
    }
    const body: unknown = await response.json().catch((error: unknown) => {
      if (signal?.aborted || isAbort(error)) throw error;
      return undefined;
    });
    if (!response.ok) {
      const parsed = apiErrorSchema.safeParse(body);
      if (parsed.success) throw new NetworkError(parsed.data.error.code, parsed.data.error.message);
      throw new NetworkError(
        STATUS_CODES[response.status] ?? 'upstream',
        `The server answered with an error (HTTP ${response.status}).`,
      );
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new NetworkError('upstream', 'The server sent data we could not read.');
    }
    return parsed.data;
  }

  return {
    source: 'transitland',

    isAvailable(options) {
      available ??= get('/api/status', {}, statusSchema, options?.signal).then(
        (status) => status.live,
        (error: unknown) => {
          // An aborted check proves nothing: ask again next time.
          if (isAbort(error)) available = undefined;
          return false;
        },
      );
      return available;
    },

    async listNetworks(search, options) {
      const query = search.trim();
      if (query.length < MIN_SEARCH_LENGTH) return [];
      if (query.length > MAX_SEARCH_LENGTH)
        throw new NetworkError('invalid-input', 'That search is too long.');
      const body = await get(
        '/api/networks',
        { search: query },
        networkListSchema,
        options?.signal,
      );
      return body.networks;
    },

    async getNetwork(networkId, options) {
      checkNetworkId(networkId);
      const known = networks.get(networkId);
      if (known) return known;
      const body = await get(
        '/api/network',
        { id: networkId },
        networkResponseSchema,
        options?.signal,
      );
      return networks.set(networkId, body.network);
    },

    async listRoutes(networkId, options) {
      checkNetworkId(networkId);
      const known = routeLists.get(networkId);
      if (known) return known;
      const body = await get(
        '/api/routes',
        { network: networkId },
        routeListSchema,
        options?.signal,
      );
      return routeLists.set(networkId, body.routes);
    },

    async getRouteGeometry(routeId, options) {
      checkRouteId(routeId);
      const known = geometries.get(routeId);
      if (known) return known;
      const body = await get(
        '/api/route-geometry',
        { route: routeId },
        routeGeometrySchema,
        options?.signal,
      );
      if (body.routeId !== routeId) {
        throw new NetworkError('upstream', 'The server sent the shape of another route.');
      }
      return geometries.set(routeId, body);
    },

    async listStops(routeId, options) {
      checkRouteId(routeId);
      const known = stopLists.get(routeId);
      if (known) return known;
      const body = await get('/api/stops', { route: routeId }, stopListSchema, options?.signal);
      return stopLists.set(routeId, body.stops);
    },
  };
}
