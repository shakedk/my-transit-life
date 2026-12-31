// What our /api routes ask of Transitland, answered in our contract's shapes. It caches every
// answer (the free tier has a monthly cap), shares one upstream call between identical
// questions asked at the same time, pages through route lists on the server, and charges every
// upstream call to the asking client and the shared budget (upstream-budget.ts). UK Bus Open
// Data (BODS) networks and routes are hidden unless `allowBods` (bods.ts).
//
// Upstream calls per question (cached afterwards):
//   searchNetworks   1   /operators?search=
//   getNetwork       1 + one per GTFS feed (licenses; each cached a day)
//   listRoutes       one per 1,000 route records (BVG: 1 page); each page is cached on its own
//                    for an hour, so a list cut short by the budget resumes where it stopped.
//                    With an area, only the routes that run in it (national operators, such as
//                    Egged with 1,400 routes, list about 200 in Tel Aviv)
//   getRouteGeometry + listStops   1 together: /routes/{id} has both the shape and the stops
//   listAreaSystems  one per 100 operators in the box (/operators?bbox=), at most MAX_AREA_PAGES

import { formatBbox, type AreaSystem, type Bbox } from '@/domain/area';
import {
  NetworkError,
  type NetworkSummary,
  type RouteGeometry,
  type RouteSummary,
  type StopSummary,
} from '@/domain/network';
import { AsyncCache } from '../async-cache';
import type { UpstreamBudget } from '../upstream-budget';
import { toAreaSystems } from './area';
import { bodsHidden, isBodsFeed, isBodsFeedId, isBodsOperator, isBodsRoute } from './bods';
import type { TransitlandClient, UpstreamParams } from './client';
import {
  gtfsFeedIds,
  networkCredit,
  saleUse,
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
  type RawOperator,
  type RawRoute,
} from './schemas';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MB = 1 << 20;

/** How long each kind of answer stays cached on the server. */
export const SERVER_TTL_MS = {
  search: HOUR,
  network: 24 * HOUR,
  /** A network whose credit may be incomplete (a license we could not read): ask again soon. */
  networkIncomplete: 5 * MINUTE,
  feed: 24 * HOUR,
  routes: 12 * HOUR,
  routePage: HOUR,
  route: 24 * HOUR,
  area: 24 * HOUR,
  /** "No such thing" answers, so a bad id can't make us ask again and again. */
  notFound: 10 * MINUTE,
} as const;

/**
 * Most bytes each cache keeps (about the answers' JSON length; the heap holds roughly two to
 * three times that, plus the serialized copy api.ts keeps beside each answer). About 100 MB of
 * JSON in all.
 */
export const SERVER_CACHE_BYTES = {
  search: 4 * MB,
  network: 1 * MB,
  feed: 1 * MB,
  routes: 16 * MB,
  routePages: 16 * MB,
  route: 64 * MB,
  area: 4 * MB,
} as const;

/** Operator records per page. */
export const PAGE_SIZE = 100;
/** Route records per page (Transitland's maximum for /routes: 1,000). */
export const ROUTE_PAGE_SIZE = 1000;
/** Most pages read for one operator: 5,000 route records, far above any real city. */
export const DEFAULT_MAX_PAGES = 5;
/** Most pages of operators read for one area: 300 operators, far above any real city. */
export const MAX_AREA_PAGES = 3;
/** Most feeds whose license we read for one network. */
export const MAX_LICENSE_FEEDS = 5;

/** Who asked, so the upstream calls a question causes are charged to them. */
export interface UpstreamCall {
  /**
   * The client's rate-limit key (client-address.ts). Null when the server cannot tell clients
   * apart: only everyone's limits apply (upstream-budget.ts).
   */
  client: string | null;
}

/** One network, and whether its credit is complete (see networkCredit). */
export interface NetworkDetail {
  network: NetworkSummary;
  attributionComplete: boolean;
}

export interface TransitlandService {
  searchNetworks(search: string, call?: UpstreamCall): Promise<NetworkSummary[]>;
  /** One network, with the attribution its feeds' licenses ask for. */
  getNetwork(networkId: string, call?: UpstreamCall): Promise<NetworkDetail>;
  /**
   * The routes of a network; with `area` (already checked and rounded: see roundBboxOutward),
   * only the routes that run in it.
   */
  listRoutes(networkId: string, call?: UpstreamCall, area?: Bbox): Promise<RouteSummary[]>;
  /**
   * The routes in `area`, or, when Transitland times out on the area query (a cold one can take
   * 40 s), every route of the network with `areaIgnored`. The fallback is not cached as the area's.
   */
  listAreaRoutes(
    networkId: string,
    call: UpstreamCall | undefined,
    area: Bbox,
  ): Promise<{ routes: RouteSummary[]; areaIgnored: boolean }>;
  getRouteGeometry(routeId: string, call?: UpstreamCall): Promise<RouteGeometry>;
  listStops(routeId: string, call?: UpstreamCall): Promise<StopSummary[]>;
  /**
   * The systems that run in `bbox` (already checked and rounded: see roundBboxOutward), local
   * ones first (transitland/area.ts).
   */
  listAreaSystems(bbox: Bbox, call?: UpstreamCall): Promise<AreaSystem[]>;
}

export interface TransitlandServiceOptions {
  client: TransitlandClient;
  /** What upstream calls may cost (per client, everyone, per day). None: no limit (tests). */
  budget?: UpstreamBudget;
  maxPages?: number;
  /**
   * True shows UK Bus Open Data (BODS) feeds (TRANSITLAND_ALLOW_BODS=1). Default false: BODS-only
   * networks are left out of searches, and asking for one, or for a BODS route, answers a
   * "not found" notice saying why (bods.ts).
   */
  allowBods?: boolean;
  /** The caches' clock, in milliseconds. */
  now?: () => number;
  log?: (message: string) => void;
}

/** The client charged when a call names nobody (only tests and scripts do that). */
const NOBODY: UpstreamCall = { client: 'server' };

/** One page of an operator's route list, and the cursor to the next one (null: the last). */
interface RoutePage {
  routes: RawRoute[];
  next: number | null;
}

function unreadable(): NetworkError {
  return new NetworkError('upstream', 'Transitland sent an answer we could not read.');
}

export function createTransitlandService(options: TransitlandServiceOptions): TransitlandService {
  const {
    client,
    budget,
    maxPages = DEFAULT_MAX_PAGES,
    allowBods = false,
    now,
    log = (message: string) => console.warn(`[transitland] ${message}`),
  } = options;
  // One cache per kind of answer, bounded by bytes.
  function cache<T>(maxBytes: number, ttlMs: number, ttlOf?: (value: T) => number) {
    return new AsyncCache<T>({
      maxBytes,
      ttlMs,
      notFoundTtlMs: SERVER_TTL_MS.notFound,
      ...(ttlOf ? { ttlOf } : {}),
      ...(now ? { now } : {}),
    });
  }
  const searches = cache<NetworkSummary[]>(SERVER_CACHE_BYTES.search, SERVER_TTL_MS.search);
  const networks = cache<NetworkDetail>(SERVER_CACHE_BYTES.network, SERVER_TTL_MS.network, (d) =>
    d.attributionComplete ? SERVER_TTL_MS.network : SERVER_TTL_MS.networkIncomplete,
  );
  const feeds = cache<RawFeed | null>(SERVER_CACHE_BYTES.feed, SERVER_TTL_MS.feed);
  const routeLists = cache<RouteSummary[]>(SERVER_CACHE_BYTES.routes, SERVER_TTL_MS.routes);
  const routePages = cache<RoutePage>(SERVER_CACHE_BYTES.routePages, SERVER_TTL_MS.routePage);
  const routeDetails = cache<RouteDetail>(SERVER_CACHE_BYTES.route, SERVER_TTL_MS.route);
  const areas = cache<AreaSystem[]>(SERVER_CACHE_BYTES.area, SERVER_TTL_MS.area);

  /** One upstream call, charged to `call`'s client first (a BudgetError when it can't pay). */
  async function upstream(
    call: UpstreamCall,
    endpoint: string,
    params?: UpstreamParams,
  ): Promise<unknown> {
    budget?.charge(call.client);
    return client.get(endpoint, params);
  }

  async function operator(call: UpstreamCall, networkId: string) {
    const body = operatorsEnvelope.safeParse(
      await upstream(call, 'operators', { onestop_id: networkId }),
    );
    if (!body.success) throw unreadable();
    const found = parseEach(body.data.operators, rawOperatorSchema).find(
      (op) => op.onestop_id === networkId,
    );
    if (!found) throw new NetworkError('not-found', 'There is no such network.');
    return found;
  }

  function feed(call: UpstreamCall, feedId: string): Promise<RawFeed | null> {
    return feeds.get(feedId, async () => {
      const body = feedsEnvelope.safeParse(await upstream(call, 'feeds', { onestop_id: feedId }));
      if (!body.success) throw unreadable();
      return parseEach(body.data.feeds, rawFeedSchema).find((f) => f.onestop_id === feedId) ?? null;
    });
  }

  function routePage(
    call: UpstreamCall,
    networkId: string,
    area: string | null,
    after: number | undefined,
  ): Promise<RoutePage> {
    return routePages.get(`${networkId} ${area ?? 'all'} ${after ?? 'first'}`, async () => {
      const params: UpstreamParams = {
        operator_onestop_id: networkId,
        limit: String(ROUTE_PAGE_SIZE),
      };
      if (area) params.bbox = area;
      if (after !== undefined) params.after = String(after);
      const body = routesEnvelope.safeParse(await upstream(call, 'routes', params));
      if (!body.success) throw unreadable();
      const routes = parseEach(body.data.routes, rawRouteSchema);
      const next = body.data.routes.length === 0 ? null : (body.data.meta?.after ?? null);
      return { routes, next };
    });
  }

  async function allRoutePages(
    call: UpstreamCall,
    networkId: string,
    area: string | null,
  ): Promise<RawRoute[]> {
    const records: RawRoute[] = [];
    let after: number | undefined;
    for (let page = 0; page < maxPages; page++) {
      // Each page needs the cursor from the one before, so they can't run in parallel.
      // oxlint-disable-next-line no-await-in-loop
      const { routes, next } = await routePage(call, networkId, area, after);
      records.push(...routes);
      if (next === null || next === after) return records;
      after = next;
    }
    log(`routes: stopped after ${maxPages} pages`);
    return records;
  }

  /** Every operator in the box, page by page (each page charged), at most MAX_AREA_PAGES. */
  async function areaOperators(call: UpstreamCall, bbox: string): Promise<RawOperator[]> {
    const records: RawOperator[] = [];
    let after: number | undefined;
    for (let page = 0; page < MAX_AREA_PAGES; page++) {
      const params: UpstreamParams = { bbox, limit: String(PAGE_SIZE) };
      if (after !== undefined) params.after = String(after);
      // Each page needs the cursor from the one before.
      // oxlint-disable-next-line no-await-in-loop
      const body = operatorsEnvelope.safeParse(await upstream(call, 'operators', params));
      if (!body.success) throw unreadable();
      records.push(...parseEach(body.data.operators, rawOperatorSchema));
      const next = body.data.operators.length === 0 ? null : (body.data.meta?.after ?? null);
      if (next === null || next === after) return records;
      after = next;
    }
    log(`area: stopped after ${MAX_AREA_PAGES} pages`);
    return records;
  }

  function routeDetail(call: UpstreamCall, routeId: string): Promise<RouteDetail> {
    return routeDetails.get(routeId, async () => {
      const body = routesEnvelope.safeParse(
        await upstream(call, `routes/${routeId}`, { include_geometry: 'true' }),
      );
      if (!body.success) throw unreadable();
      const record = parseEach(body.data.routes, rawRouteSchema).find(
        (r) => String(r.id) === routeId,
      );
      if (!record) throw new NetworkError('not-found', 'There is no such route.');
      if (!allowBods && isBodsRoute(record)) throw bodsHidden('route');
      return normalizeRouteDetail(record);
    });
  }

  async function network(call: UpstreamCall, networkId: string): Promise<NetworkDetail> {
    const op = await operator(call, networkId);
    if (!allowBods && isBodsOperator(op)) throw bodsHidden('network');
    // Hidden BODS feeds lend the network no data, so they are not credited either.
    const allIds = gtfsFeedIds(op).filter((id) => allowBods || !isBodsFeedId(id));
    const ids = allIds.slice(0, MAX_LICENSE_FEEDS);
    if (allIds.length > ids.length) {
      log(`network: read ${ids.length} of ${allIds.length} feed licenses`);
    }
    // A license we can't read must not hide the network; the credit then says to check the
    // license, and the answer is kept only briefly (and never by browsers or CDNs).
    const results = await Promise.allSettled(ids.map((id) => feed(call, id)));
    const fetched = results.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
    // A feed record also shows its URLs: one on bus-data.dft.gov.uk is BODS whatever its id.
    const bods = allowBods ? [] : fetched.filter(isBodsFeed);
    if (bods.length > 0 && bods.length === allIds.length) throw bodsHidden('network');
    const read = fetched.filter((f) => !bods.includes(f));
    const missing = allIds.length > ids.length || fetched.length < ids.length;
    const credit = networkCredit({
      operatorName: op.name ?? op.short_name ?? networkId,
      operatorId: networkId,
      feeds: read,
      missing,
    });
    if (!credit.complete) log('network: credit may be incomplete; it asks to check the license');
    const summary = toNetworkSummary(op, credit.text);
    if (!summary) throw new NetworkError('not-found', 'There is no such network.');
    return {
      network: { ...summary, saleUse: saleUse(read, missing) },
      attributionComplete: credit.complete,
    };
  }

  return {
    searchNetworks(search, call = NOBODY) {
      const query = search.trim().toLowerCase();
      return searches.get(query, async () => {
        const body = operatorsEnvelope.safeParse(
          await upstream(call, 'operators', { search: query, limit: '50' }),
        );
        if (!body.success) throw unreadable();
        const operators = parseEach(body.data.operators, rawOperatorSchema);
        return toNetworkList(allowBods ? operators : operators.filter((op) => !isBodsOperator(op)));
      });
    },

    getNetwork(networkId, call = NOBODY) {
      return networks.get(networkId, () => network(call, networkId));
    },

    listRoutes(networkId, call = NOBODY, area) {
      const box = area ? formatBbox(area) : null;
      return routeLists.get(`${networkId} ${box ?? 'all'}`, async () => {
        const records = await allRoutePages(call, networkId, box);
        const shown = allowBods ? records : records.filter((r) => !isBodsRoute(r));
        if (records.length > 0 && shown.length === 0) throw bodsHidden('network');
        return normalizeRoutes(shown, networkId);
      });
    },

    async listAreaRoutes(networkId, call = NOBODY, area) {
      try {
        return { routes: await this.listRoutes(networkId, call, area), areaIgnored: false };
      } catch (error) {
        if (!(error instanceof NetworkError) || error.code !== 'timeout') throw error;
        log(`routes: the area query for ${networkId} timed out; listing all its routes`);
        return { routes: await this.listRoutes(networkId, call), areaIgnored: true };
      }
    },

    async getRouteGeometry(routeId, call = NOBODY) {
      return (await routeDetail(call, routeId)).geometry;
    },

    async listStops(routeId, call = NOBODY) {
      return (await routeDetail(call, routeId)).stops;
    },

    listAreaSystems(bbox, call = NOBODY) {
      const key = formatBbox(bbox);
      return areas.get(key, async () => {
        const operators = await areaOperators(call, key);
        // The same rule as searchNetworks: BODS-only operators stay hidden (bods.ts).
        const shown = allowBods ? operators : operators.filter((op) => !isBodsOperator(op));
        return toAreaSystems(shown, bbox);
      });
    },
  };
}
