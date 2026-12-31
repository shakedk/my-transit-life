// The live provider: Transitland data through our own /api routes (the browser never sees the
// key). Every answer is checked against the contract's schemas, every failure becomes a
// NetworkError with a message safe to show. An aborted call rejects with the AbortError.

import { z } from 'zod';
import {
  formatNear,
  roundNear,
  areaBboxSchema,
  areaSystemListSchema,
  formatBbox,
  placeListSchema,
  PLACES_ATTRIBUTION,
  roundBboxOutward,
  type AreaSystem,
  type Bbox,
  type PlaceList,
} from '@/domain/area';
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
/** Place searches longer than this are refused (the server's limit). */
export const MAX_PLACE_SEARCH_LENGTH = 80;

/** How long one call to our API may take (a big route list pages for a while on the server). */
export const CLIENT_TIMEOUT_MS = 60_000;
/** How long one status check may take, and the waits before trying again (then: unreachable). */
export const STATUS_TIMEOUT_MS = 10_000;
export const STATUS_RETRY_DELAYS_MS: readonly number[] = [500, 1500];

/**
 * Whether live data can be used: `available` (the server has a Transitland key), `unavailable`
 * (it says it has none, or has no API at all), or `unreachable` (it could not be asked right now;
 * the next call asks again).
 */
export type LiveStatus = 'available' | 'unavailable' | 'unreachable';

/** Settings for one place search. */
export interface PlaceSearchOptions extends CallOptions {
  /** Names in this language: a 2-letter ISO 639-1 code such as "de". Default: Geoapify's. */
  lang?: string;
  /** Rank places near this point first (the poster map's center); rounded to NEAR_GRID_DEG. */
  near?: readonly [number, number];
}

/** A place search's text as the server sees it: spaces collapsed, trimmed. */
export function normalizePlaceSearch(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim();
}

export interface LiveProvider extends NetworkProvider {
  readonly source: 'transitland';
  /** One network, with the credit its feeds' licenses ask for (search results carry a generic one). */
  getNetwork(networkId: string, options?: CallOptions): Promise<NetworkSummary>;
  /**
   * Whether live data can be used. A definite answer is kept for the page; a failed check is
   * retried with a backoff and, if it still fails, answered `unreachable` and NOT kept.
   */
  liveStatus(options?: CallOptions): Promise<LiveStatus>;
  /**
   * Places for `text` (cities, districts, neighbourhoods) and the credit to show with them.
   * Shorter than 2 characters: no places, no call. Throws NetworkError('unavailable') when the
   * server has no place search.
   */
  searchPlaces(text: string, options?: PlaceSearchOptions): Promise<PlaceList>;
  /**
   * The transit systems in the map area `bbox`, local ones first. Throws
   * NetworkError('invalid-input') for a bad or too big area (at most 1° each way), before any call.
   */
  getAreaSystems(bbox: Bbox, options?: CallOptions): Promise<AreaSystem[]>;
}

export interface LiveProviderOptions {
  fetch?: typeof fetch;
  /** Prefix for our API (default: same origin). */
  baseUrl?: string;
  /** Per call (default CLIENT_TIMEOUT_MS). */
  timeoutMs?: number;
  /** Waits between status checks (tests pass a fast one). */
  sleep?: (ms: number) => Promise<void>;
}

/** Statuses that say what went wrong even without our error body (a platform's error page). */
const STATUS_CODES: Readonly<Record<number, NetworkErrorCode>> = {
  400: 'invalid-input',
  404: 'not-found',
  429: 'rate-limited',
  504: 'timeout',
};

const MESSAGES = {
  unreachable: 'Could not reach the server. Check your connection.',
  dropped: 'The connection dropped while loading. Try again.',
  timeout: 'The server took too long to answer. Try again.',
  unreadable: 'The server sent data we could not read.',
} as const;

const statusSchema = z.object({ live: z.boolean() });
const networkResponseSchema = z.object({
  network: networkSummarySchema,
  /** False when the credit may be incomplete: such an answer is not kept (see the server). */
  attributionComplete: z.boolean().optional(),
});

/** Most bytes of answers each cache keeps (the answers' JSON length). */
const CACHE_BYTES = {
  networks: 512 * 1024,
  routeLists: 8 << 20,
  geometries: 16 << 20,
  stopLists: 4 << 20,
  places: 256 * 1024,
  areas: 1 << 20,
} as const;

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** `promise`, or an AbortError as soon as `signal` aborts (the work itself goes on). */
export function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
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

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function createLiveProvider(settings: LiveProviderOptions = {}): LiveProvider {
  const fetchImpl = settings.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const base = settings.baseUrl ?? '';
  const timeoutMs = settings.timeoutMs ?? CLIENT_TIMEOUT_MS;
  const sleep = settings.sleep ?? wait;
  // A definite status ('available' or 'unavailable'), and the check running now.
  let known: Exclude<LiveStatus, 'unreachable'> | undefined;
  let checking: Promise<LiveStatus> | undefined;
  // Finished answers, so picking a network or route again costs nothing (on top of the browser's
  // HTTP cache, which the API's Cache-Control headers allow). Requests in flight are not shared:
  // each caller can cancel its own.
  const networks = new BoundedMap<NetworkSummary>(CACHE_BYTES.networks);
  const routeLists = new BoundedMap<RouteSummary[]>(CACHE_BYTES.routeLists);
  const geometries = new BoundedMap<RouteGeometry>(CACHE_BYTES.geometries);
  const stopLists = new BoundedMap<StopSummary[]>(CACHE_BYTES.stopLists);
  const placeLists = new BoundedMap<PlaceList>(CACHE_BYTES.places);
  const areas = new BoundedMap<AreaSystem[]>(CACHE_BYTES.areas);

  /**
   * GETs one of our API routes and checks the answer against `schema`. Also returns the answer's
   * size (its text length), for the caches.
   */
  async function get<T>(
    path: string,
    params: Record<string, string>,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
    limitMs = timeoutMs,
  ): Promise<{ data: T; bytes: number }> {
    const query = new URLSearchParams(params).toString();
    const url = `${base}${path}${query ? `?${query}` : ''}`;
    const timeout = AbortSignal.timeout(limitMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    /** The error for a failure: the caller's abort as is, else a NetworkError. */
    const failed = (error: unknown, otherwise: string): unknown => {
      if (signal?.aborted || (isAbort(error) && !timeout.aborted)) return error;
      if (timeout.aborted) return new NetworkError('timeout', MESSAGES.timeout);
      return new NetworkError('upstream', otherwise);
    };

    let response: Response;
    let text: string;
    try {
      response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: combined,
      });
    } catch (error) {
      throw failed(error, MESSAGES.unreachable);
    }
    try {
      text = await response.text();
    } catch (error) {
      throw failed(error, MESSAGES.dropped);
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    if (!response.ok) {
      // Only our own error body says what our server meant (for example "unavailable").
      const parsed = apiErrorSchema.safeParse(body);
      if (parsed.success) throw new NetworkError(parsed.data.error.code, parsed.data.error.message);
      throw new NetworkError(
        STATUS_CODES[response.status] ?? 'upstream',
        `The server could not answer (HTTP ${response.status}). Try again in a moment.`,
      );
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new NetworkError('upstream', MESSAGES.unreadable);
    return { data: parsed.data, bytes: text.length };
  }

  /** Asks /api/status, trying again after a failure; 'unreachable' when every try failed. */
  async function checkStatus(): Promise<LiveStatus> {
    for (let attempt = 0; ; attempt++) {
      try {
        // Tries go one after the other, with a wait between them.
        // oxlint-disable-next-line no-await-in-loop
        const { data } = await get('/api/status', {}, statusSchema, undefined, STATUS_TIMEOUT_MS);
        return data.live ? 'available' : 'unavailable';
      } catch (error) {
        // A server without our API (a plain 404 page) has no live data: that is an answer.
        if (error instanceof NetworkError && error.code === 'not-found') return 'unavailable';
        const delay = STATUS_RETRY_DELAYS_MS[attempt];
        if (delay === undefined) return 'unreachable';
        // oxlint-disable-next-line no-await-in-loop
        await sleep(delay);
      }
    }
  }

  return {
    source: 'transitland',

    liveStatus(options) {
      if (known) return Promise.resolve(known);
      // One check for every caller, started without any caller's signal: one caller giving up
      // must not decide the answer for the others.
      checking ??= checkStatus()
        .then((status) => {
          if (status !== 'unreachable') known = status;
          return status;
        })
        .finally(() => {
          checking = undefined;
        });
      return abortable(checking, options?.signal);
    },

    async listNetworks(search, options) {
      const query = search.trim();
      if (query.length < MIN_SEARCH_LENGTH) return [];
      if (query.length > MAX_SEARCH_LENGTH)
        throw new NetworkError('invalid-input', 'That search is too long.');
      const { data } = await get(
        '/api/networks',
        { search: query },
        networkListSchema,
        options?.signal,
      );
      return data.networks;
    },

    async getNetwork(networkId, options) {
      checkNetworkId(networkId);
      const cached = networks.get(networkId);
      if (cached) return cached;
      const { data, bytes } = await get(
        '/api/network',
        { id: networkId },
        networkResponseSchema,
        options?.signal,
      );
      // A credit the server could not complete is not kept: asking again may complete it.
      if (data.attributionComplete === false) return data.network;
      return networks.set(networkId, data.network, bytes);
    },

    async listRoutes(networkId, options) {
      checkNetworkId(networkId);
      // The area on the server's grid: nearby views share one entry here and on the server.
      const area = options?.area ? formatBbox(roundBboxOutward(options.area)) : null;
      const key = `${networkId} ${area ?? 'all'}`;
      const cached = routeLists.get(key);
      if (cached) return cached;
      const { data, bytes } = await get(
        '/api/routes',
        area ? { network: networkId, bbox: area } : { network: networkId },
        routeListSchema,
        options?.signal,
      );
      // Transitland was too slow with the area: use the full list now, ask again next time.
      if (data.areaIgnored) return data.routes;
      return routeLists.set(key, data.routes, bytes);
    },

    async getRouteGeometry(routeId, options) {
      checkRouteId(routeId);
      const cached = geometries.get(routeId);
      if (cached) return cached;
      const { data, bytes } = await get(
        '/api/route-geometry',
        { route: routeId },
        routeGeometrySchema,
        options?.signal,
      );
      if (data.routeId !== routeId) {
        throw new NetworkError('upstream', 'The server sent the shape of another route.');
      }
      return geometries.set(routeId, data, bytes);
    },

    async listStops(routeId, options) {
      checkRouteId(routeId);
      const cached = stopLists.get(routeId);
      if (cached) return cached;
      const { data, bytes } = await get(
        '/api/stops',
        { route: routeId },
        stopListSchema,
        options?.signal,
      );
      return stopLists.set(routeId, data.stops, bytes);
    },

    async searchPlaces(text, options) {
      const query = normalizePlaceSearch(text);
      if (query.length < MIN_SEARCH_LENGTH) return { places: [], attribution: PLACES_ATTRIBUTION };
      if (query.length > MAX_PLACE_SEARCH_LENGTH) {
        throw new NetworkError('invalid-input', 'That search is too long.');
      }
      const lang = options?.lang;
      if (lang !== undefined && !/^[a-z]{2}$/u.test(lang)) {
        throw new NetworkError('invalid-input', 'Not a valid language code.');
      }
      const near = options?.near ? formatNear(roundNear(options.near)) : null;
      const key = `${lang ?? '-'} ${near ?? '-'} ${query.toLowerCase()}`;
      const cached = placeLists.get(key);
      if (cached) return cached;
      const params: Record<string, string> = { text: query };
      if (lang) params['lang'] = lang;
      if (near) params['near'] = near;
      const { data, bytes } = await get('/api/places', params, placeListSchema, options?.signal);
      return placeLists.set(key, data, bytes);
    },

    async getAreaSystems(bbox, options) {
      const checked = areaBboxSchema.safeParse(bbox);
      if (!checked.success) {
        throw new NetworkError(
          'invalid-input',
          checked.error.issues[0]?.message ?? 'Not a valid map area.',
        );
      }
      // The server rounds the same way: one URL per grid cell, so the browser cache helps too.
      const key = formatBbox(roundBboxOutward(checked.data));
      const cached = areas.get(key);
      if (cached) return cached;
      const { data, bytes } = await get(
        '/api/area',
        { bbox: key },
        areaSystemListSchema,
        options?.signal,
      );
      return areas.set(key, data.systems, bytes);
    },
  };
}
