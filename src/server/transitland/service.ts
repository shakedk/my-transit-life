// What our /api routes ask of Transitland, answered in our contract's shapes. It caches every
// answer (the free tier has a monthly cap), shares one upstream call between identical
// questions asked at the same time, and pages through route lists on the server.
//
// Upstream calls per question (cached afterwards):
//   searchNetworks   1   /operators?search=
//   getNetwork       1 + one per GTFS feed (licenses; each cached a day)
//   listRoutes       one per 100 route records (BVG: 6 pages)
//   getRouteGeometry + listStops   1 together: /routes/{id} has both the shape and the stops

import {
  NetworkError,
  type NetworkSummary,
  type RouteGeometry,
  type RouteSummary,
  type StopSummary,
} from '@/domain/network';
import { AsyncCache } from '../async-cache';
import type { RateLimiter } from '../rate-limit';
import type { TransitlandClient, UpstreamParams } from './client';
import {
  GENERIC_ATTRIBUTION,
  gtfsFeedIds,
  licenseAttribution,
  normalizeRouteDetail,
  normalizeRoutes,
  toNetworkList,
  toNetworkSummary,
  type RouteDetail,
} from './normalize';
import {
  feedsEnvelope,
  operatorsEnvelope,
  parseEach,
  rawFeedSchema,
  rawOperatorSchema,
  rawRouteSchema,
  routesEnvelope,
  type RawFeed,
  type RawRoute,
} from './schemas';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** How long each kind of answer stays cached on the server. */
export const SERVER_TTL_MS = {
  search: HOUR,
  network: 24 * HOUR,
  feed: 24 * HOUR,
  routes: 12 * HOUR,
  route: 24 * HOUR,
  /** "No such thing" answers, so a bad id can't make us ask again and again. */
  notFound: 10 * MINUTE,
} as const;

/** Route records per page (Transitland's maximum). */
export const PAGE_SIZE = 100;
/** Most pages read for one operator: 2,500 route records, far above any real city. */
export const DEFAULT_MAX_PAGES = 25;
/** Most feeds whose license we read for one network. */
const MAX_LICENSE_FEEDS = 5;

export interface TransitlandService {
  searchNetworks(search: string): Promise<NetworkSummary[]>;
  /** One network, with the attribution its feeds' licenses ask for. */
  getNetwork(networkId: string): Promise<NetworkSummary>;
  listRoutes(networkId: string): Promise<RouteSummary[]>;
  getRouteGeometry(routeId: string): Promise<RouteGeometry>;
  listStops(routeId: string): Promise<StopSummary[]>;
}

export interface TransitlandServiceOptions {
  client: TransitlandClient;
  /** One shared budget for all upstream calls (protects the monthly cap). */
  upstreamLimiter?: RateLimiter;
  maxPages?: number;
  /** The caches' clock, in milliseconds. */
  now?: () => number;
  log?: (message: string) => void;
}

function unreadable(): NetworkError {
  return new NetworkError('upstream', 'Transitland sent an answer we could not read.');
}

export function createTransitlandService(options: TransitlandServiceOptions): TransitlandService {
  const {
    client,
    upstreamLimiter,
    maxPages = DEFAULT_MAX_PAGES,
    now,
    log = (message: string) => console.warn(`[transitland] ${message}`),
  } = options;
  // One cache per kind of answer, sized for a busy day of posters.
  const cache = <T>(maxEntries: number, ttlMs: number) =>
    new AsyncCache<T>({
      maxEntries,
      ttlMs,
      notFoundTtlMs: SERVER_TTL_MS.notFound,
      ...(now ? { now } : {}),
    });
  const searches = cache<NetworkSummary[]>(200, SERVER_TTL_MS.search);
  const networks = cache<NetworkSummary>(100, SERVER_TTL_MS.network);
  const feeds = cache<RawFeed | null>(100, SERVER_TTL_MS.feed);
  const routeLists = cache<RouteSummary[]>(50, SERVER_TTL_MS.routes);
  const routeDetails = cache<RouteDetail>(500, SERVER_TTL_MS.route);

  function upstream(endpoint: string, params?: UpstreamParams): Promise<unknown> {
    if (upstreamLimiter && !upstreamLimiter.take('transitland').ok) {
      return Promise.reject(
        new NetworkError('rate-limited', 'Live data is busy right now. Try again in a minute.'),
      );
    }
    return client.get(endpoint, params);
  }

  async function operator(networkId: string) {
    const body = operatorsEnvelope.safeParse(
      await upstream('operators', { onestop_id: networkId }),
    );
    if (!body.success) throw unreadable();
    const found = parseEach(body.data.operators, rawOperatorSchema).find(
      (op) => op.onestop_id === networkId,
    );
    if (!found) throw new NetworkError('not-found', 'There is no such network.');
    return found;
  }

  function feed(feedId: string): Promise<RawFeed | null> {
    return feeds.get(feedId, async () => {
      const body = feedsEnvelope.safeParse(await upstream('feeds', { onestop_id: feedId }));
      if (!body.success) throw unreadable();
      return parseEach(body.data.feeds, rawFeedSchema).find((f) => f.onestop_id === feedId) ?? null;
    });
  }

  async function allRoutePages(networkId: string): Promise<RawRoute[]> {
    const records: RawRoute[] = [];
    let after: number | undefined;
    for (let page = 0; page < maxPages; page++) {
      const params: UpstreamParams = { operator_onestop_id: networkId, limit: String(PAGE_SIZE) };
      if (after !== undefined) params.after = String(after);
      // Each page needs the cursor from the one before, so they can't run in parallel.
      // oxlint-disable-next-line no-await-in-loop
      const body = routesEnvelope.safeParse(await upstream('routes', params));
      if (!body.success) throw unreadable();
      records.push(...parseEach(body.data.routes, rawRouteSchema));
      const next = body.data.meta?.after ?? undefined;
      if (next === undefined || body.data.routes.length === 0 || next === after) return records;
      after = next;
    }
    log(`routes: stopped after ${maxPages} pages`);
    return records;
  }

  function routeDetail(routeId: string): Promise<RouteDetail> {
    return routeDetails.get(routeId, async () => {
      const body = routesEnvelope.safeParse(
        await upstream(`routes/${routeId}`, { include_geometry: 'true' }),
      );
      if (!body.success) throw unreadable();
      const record = parseEach(body.data.routes, rawRouteSchema).find(
        (r) => String(r.id) === routeId,
      );
      if (!record) throw new NetworkError('not-found', 'There is no such route.');
      return normalizeRouteDetail(record);
    });
  }

  return {
    searchNetworks(search) {
      const query = search.trim().toLowerCase();
      return searches.get(query, async () => {
        const body = operatorsEnvelope.safeParse(
          await upstream('operators', { search: query, limit: '50' }),
        );
        if (!body.success) throw unreadable();
        return toNetworkList(parseEach(body.data.operators, rawOperatorSchema));
      });
    },

    getNetwork(networkId) {
      return networks.get(networkId, async () => {
        const op = await operator(networkId);
        const ids = gtfsFeedIds(op).slice(0, MAX_LICENSE_FEEDS);
        // A license we can't read must not hide the network: fall back to the generic credit.
        const results = await Promise.allSettled(ids.map((id) => feed(id)));
        const licensed = results.flatMap((r) =>
          r.status === 'fulfilled' && r.value ? [r.value] : [],
        );
        const summary = toNetworkSummary(
          op,
          licensed.length > 0 ? licenseAttribution(licensed) : GENERIC_ATTRIBUTION,
        );
        if (!summary) throw new NetworkError('not-found', 'There is no such network.');
        return summary;
      });
    },

    listRoutes(networkId) {
      return routeLists.get(networkId, async () =>
        normalizeRoutes(await allRoutePages(networkId), networkId),
      );
    },

    async getRouteGeometry(routeId) {
      return (await routeDetail(routeId)).geometry;
    },

    async listStops(routeId) {
      return (await routeDetail(routeId)).stops;
    },
  };
}
