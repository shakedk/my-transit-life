// The provider the app uses: the bundled samples (always there) plus live Transitland data
// (when the server has a key). Calls go to one or the other by id:
//   - networks: sample ids end in `~sample` (SAMPLE_ID_SUFFIX), anything else is live;
//   - routes: live keys are Transitland's numeric ids, sample keys are Onestop ids (`r-…`).
// Searching lists live matches first, then sample ones. When live data is off or fails, a
// search still answers with the samples and says why in `notice`.

import {
  NetworkError,
  type CallOptions,
  type NetworkProvider,
  type NetworkSummary,
} from '@/domain/network';
import { LIVE_ROUTE_ID, MIN_SEARCH_LENGTH, type LiveProvider } from './live-provider';
import { isSampleNetworkId, type SampleProvider } from './sample-provider';

/** Networks for a search, and a sentence for the user when live data could not be used. */
export interface NetworkSearchResult {
  networks: NetworkSummary[];
  notice: string | null;
}

export type LiveStatus = 'available' | 'unavailable';

/** The app's provider: the NetworkProvider contract plus what the pickers need. */
export interface AppNetworkProvider extends NetworkProvider {
  /** Live and sample networks for `search`, with a notice when live data was not used. */
  searchNetworks(search: string, options?: CallOptions): Promise<NetworkSearchResult>;
  /**
   * One network with the full credit its data's licenses ask for. Use this (not the search
   * result) for the poster's network: live search results carry a generic credit.
   */
  getNetwork(networkId: string, options?: CallOptions): Promise<NetworkSummary>;
  /** Whether live Transitland data can be used. Checked once per page. */
  liveStatus(options?: CallOptions): Promise<LiveStatus>;
}

export const LIVE_OFF_NOTICE =
  'Live transit data is not available on this server, so only the sample networks are listed.';

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof DOMException && error.name === 'AbortError');
}

export function createAppProvider(live: LiveProvider, sample: SampleProvider): AppNetworkProvider {
  // Set when a live call says the server has no key: no point asking again on this page.
  let liveOff = false;

  async function liveStatus(options?: CallOptions): Promise<LiveStatus> {
    if (liveOff) return 'unavailable';
    return (await live.isAvailable(options)) ? 'available' : 'unavailable';
  }

  /** Remembers a live 'unavailable' answer and passes every error on. */
  function noteLiveError(error: unknown): never {
    if (error instanceof NetworkError && error.code === 'unavailable') liveOff = true;
    throw error;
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
    if (search.trim().length < MIN_SEARCH_LENGTH) return { networks: samples, notice: null };
    try {
      const found = await live.listNetworks(search, options).catch(noteLiveError);
      return { networks: [...found, ...samples], notice: null };
    } catch (error) {
      if (isAbort(error, options?.signal)) throw error;
      const reason = error instanceof NetworkError ? error.message : 'Live search failed.';
      return {
        networks: samples,
        notice: liveOff ? LIVE_OFF_NOTICE : `${reason} Showing the sample networks only.`,
      };
    }
  }

  return {
    /** Live data until a live call says it is off; the samples answer whatever is theirs. */
    get source() {
      return liveOff ? 'sample' : 'transitland';
    },
    searchNetworks,
    liveStatus,

    async listNetworks(search, options) {
      return (await searchNetworks(search, options)).networks;
    },

    getNetwork(networkId, options) {
      return forNetwork(networkId).getNetwork(networkId, options).catch(noteLiveError);
    },

    listRoutes(networkId, options) {
      return forNetwork(networkId).listRoutes(networkId, options).catch(noteLiveError);
    },

    getRouteGeometry(routeId, options) {
      return forRoute(routeId).getRouteGeometry(routeId, options).catch(noteLiveError);
    },

    listStops(routeId, options) {
      return forRoute(routeId).listStops(routeId, options).catch(noteLiveError);
    },
  };
}
