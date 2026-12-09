// The provider the app uses: the bundled samples (always there) plus live Transitland data
// (when the server has a key). Calls go to one or the other by id:
//   - networks: sample ids end in `~sample` (SAMPLE_ID_SUFFIX), anything else is live;
//   - routes: live keys are Transitland's numeric ids, sample keys are Onestop ids (`r-…`).
// Searching lists live matches first, then sample ones. When live data is off or fails, a
// search still answers with the samples and says why in `notice`. Nothing here turns live data
// off for the rest of the page: only the server saying it has no key does (see liveStatus).

import {
  NetworkError,
  type CallOptions,
  type NetworkProvider,
  type NetworkSummary,
} from '@/domain/network';
import {
  MIN_SEARCH_LENGTH,
  LIVE_ROUTE_ID,
  type LiveProvider,
  type LiveStatus,
} from './live-provider';
import { withRouteEnds, type ListedRoute } from './route-city';
import { isSampleNetworkId, type SampleProvider } from './sample-provider';

export type { LiveStatus } from './live-provider';

/** Networks for a search, and a sentence for the user when live data could not be used. */
export interface NetworkSearchResult {
  networks: NetworkSummary[];
  notice: string | null;
}

/** The app's provider: the NetworkProvider contract plus what the pickers need. */
export interface AppNetworkProvider extends NetworkProvider {
  /**
   * A network's routes in display order, each with its city and end stops when its name has
   * them (route-city.ts; Israeli feeds). Live and sample routes alike.
   */
  listRoutes(networkId: string, options?: CallOptions): Promise<ListedRoute[]>;
  /** Live and sample networks for `search`, with a notice when live data was not used. */
  searchNetworks(search: string, options?: CallOptions): Promise<NetworkSearchResult>;
  /**
   * One network with the full credit its data's licenses ask for. Use this (not the search
   * result) for the poster's network: live search results carry a generic credit.
   */
  getNetwork(networkId: string, options?: CallOptions): Promise<NetworkSummary>;
  /** Whether live Transitland data can be used (see LiveProvider.liveStatus). */
  liveStatus(options?: CallOptions): Promise<LiveStatus>;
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

  return {
    /** Live data unless the server said it has none; the samples answer whatever is theirs. */
    get source() {
      return lastStatus === 'unavailable' ? 'sample' : 'transitland';
    },
    searchNetworks,
    liveStatus,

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
