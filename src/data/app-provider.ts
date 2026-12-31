// The provider the app uses: the bundled samples (always there) plus live Transitland data
// (when the server has a key). Calls go to one or the other by id:
//   - networks: sample ids end in `~sample` (SAMPLE_ID_SUFFIX), anything else is live;
//   - routes: live keys are Transitland's numeric ids, sample keys are Onestop ids (`r-…`).
// Searching lists live matches first, then sample ones. When live data is off or fails, a
// search still answers with the samples and says why in `notice`. Nothing here turns live data
// off for the rest of the page: only the server saying it has no key does (see liveStatus).
//
// The place picker's two questions work the same way:
//   - searchPlaces: Geoapify places through /api/places; when that fails (no key, a limit), the
//     samples' cities (SAMPLE_PLACES) and the server's reason in `notice`;
//   - getAreaSystems: live systems in the map area through /api/area; when live data is off or
//     fails, the sample networks in that area and a notice. Never both: a sample BVG beside the
//     live BVG would list the same network twice.

import type { AreaSystem, Bbox, Place } from '@/domain/area';
import {
  NetworkError,
  type CallOptions,
  type RouteListOptions,
  type NetworkProvider,
  type NetworkSummary,
} from '@/domain/network';
import {
  MIN_SEARCH_LENGTH,
  LIVE_ROUTE_ID,
  normalizePlaceSearch,
  type LiveProvider,
  type LiveStatus,
  type PlaceSearchOptions,
} from './live-provider';
import { withRouteEnds, type ListedRoute } from './route-city';
import { isSampleNetworkId, type SampleProvider } from './sample-provider';

export type { LiveStatus, PlaceSearchOptions } from './live-provider';

/** Networks for a search, and a sentence for the user when live data could not be used. */
export interface NetworkSearchResult {
  networks: NetworkSummary[];
  notice: string | null;
}

/**
 * Places for a search. `attribution` is the credit to show with them (null for the built-in
 * sample places); `notice` says why place search could not be used.
 */
export interface PlaceSearchResult {
  places: Place[];
  attribution: string | null;
  notice: string | null;
}

/** The systems in a map area, and a sentence for the user when live data could not be used. */
export interface AreaSystemsResult {
  systems: AreaSystem[];
  notice: string | null;
}

/** The app's provider: the NetworkProvider contract plus what the pickers need. */
export interface AppNetworkProvider extends NetworkProvider {
  /**
   * A network's routes in display order, each with its city and end stops when its name has
   * them (route-city.ts; Israeli feeds). Live and sample routes alike.
   */
  listRoutes(networkId: string, options?: RouteListOptions): Promise<ListedRoute[]>;
  /** Live and sample networks for `search`, with a notice when live data was not used. */
  searchNetworks(search: string, options?: CallOptions): Promise<NetworkSearchResult>;
  /**
   * One network with the full credit its data's licenses ask for. Use this (not the search
   * result) for the poster's network: live search results carry a generic credit.
   */
  getNetwork(networkId: string, options?: CallOptions): Promise<NetworkSummary>;
  /** Whether live Transitland data can be used (see LiveProvider.liveStatus). */
  liveStatus(options?: CallOptions): Promise<LiveStatus>;
  /** Places for `text` (2 or more characters; fewer: none, no call). See the top. */
  searchPlaces(text: string, options?: PlaceSearchOptions): Promise<PlaceSearchResult>;
  /**
   * The transit systems in the map area `bbox`, local first. Rejects with
   * NetworkError('invalid-input') when the area is bad or bigger than 1° each way.
   */
  getAreaSystems(bbox: Bbox, options?: CallOptions): Promise<AreaSystemsResult>;
}

export const LIVE_OFF_NOTICE =
  'Live transit data is not available on this server, so only the sample networks are listed.';

export const UNREACHABLE_NOTICE =
  'Could not reach the server for live data, so only the sample networks are listed. Try again in a moment.';

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof DOMException && error.name === 'AbortError');
}

/** The notice for a live search that failed: the server's reason, then what we show instead. */
function failureNotice(error: unknown): string {
  const reason = error instanceof NetworkError ? error.message : 'Live search failed.';
  return /sample networks/iu.test(reason) ? reason : `${reason} Showing the sample networks only.`;
}

export function createAppProvider(live: LiveProvider, sample: SampleProvider): AppNetworkProvider {
  // The last status the server gave, for `source` only.
  let lastStatus: LiveStatus | undefined;

  async function liveStatus(options?: CallOptions): Promise<LiveStatus> {
    lastStatus = await live.liveStatus(options);
    return lastStatus;
  }

  const forNetwork = (networkId: string): NetworkProvider & Pick<LiveProvider, 'getNetwork'> =>
    isSampleNetworkId(networkId) ? sample : live;
  const forRoute = (routeId: string): NetworkProvider =>
    LIVE_ROUTE_ID.test(routeId) ? live : sample;

  async function searchNetworks(
    search: string,
    options?: CallOptions,
  ): Promise<NetworkSearchResult> {
    const samples = await sample.listNetworks(search, options);
    const status = await liveStatus(options);
    if (status === 'unavailable') return { networks: samples, notice: LIVE_OFF_NOTICE };
    if (status === 'unreachable') return { networks: samples, notice: UNREACHABLE_NOTICE };
    if (search.trim().length < MIN_SEARCH_LENGTH) return { networks: samples, notice: null };
    try {
      const found = await live.listNetworks(search, options);
      return { networks: [...found, ...samples], notice: null };
    } catch (error) {
      if (isAbort(error, options?.signal)) throw error;
      return { networks: samples, notice: failureNotice(error) };
    }
  }

  async function searchPlaces(
    text: string,
    options?: PlaceSearchOptions,
  ): Promise<PlaceSearchResult> {
    if (normalizePlaceSearch(text).length < MIN_SEARCH_LENGTH) {
      return { places: [], attribution: null, notice: null };
    }
    try {
      const { places, attribution } = await live.searchPlaces(text, options);
      return { places, attribution, notice: null };
    } catch (error) {
      if (isAbort(error, options?.signal)) throw error;
      if (error instanceof NetworkError && error.code === 'invalid-input') throw error;
      const places = await sample.searchPlaces(text, options);
      const reason = error instanceof NetworkError ? error.message : 'Place search failed.';
      return { places, attribution: null, notice: reason };
    }
  }

  async function getAreaSystems(bbox: Bbox, options?: CallOptions): Promise<AreaSystemsResult> {
    const status = await liveStatus(options);
    if (status === 'available') {
      try {
        return { systems: await live.getAreaSystems(bbox, options), notice: null };
      } catch (error) {
        if (isAbort(error, options?.signal)) throw error;
        if (error instanceof NetworkError && error.code === 'invalid-input') throw error;
        return {
          systems: await sample.listAreaSystems(bbox, options),
          notice: failureNotice(error),
        };
      }
    }
    const systems = await sample.listAreaSystems(bbox, options);
    return { systems, notice: status === 'unavailable' ? LIVE_OFF_NOTICE : UNREACHABLE_NOTICE };
  }

  return {
    /** Live data unless the server said it has none; the samples answer whatever is theirs. */
    get source() {
      return lastStatus === 'unavailable' ? 'sample' : 'transitland';
    },
    searchNetworks,
    liveStatus,
    searchPlaces,
    getAreaSystems,

    async listNetworks(search, options) {
      return (await searchNetworks(search, options)).networks;
    },

    getNetwork(networkId, options) {
      return forNetwork(networkId).getNetwork(networkId, options);
    },

    async listRoutes(networkId, options) {
      return (await forNetwork(networkId).listRoutes(networkId, options)).map(withRouteEnds);
    },

    getRouteGeometry(routeId, options) {
      return forRoute(routeId).getRouteGeometry(routeId, options);
    },

    listStops(routeId, options) {
      return forRoute(routeId).listStops(routeId, options);
    },
  };
}
