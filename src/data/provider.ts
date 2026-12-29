// Agent A (data) owns this file. The one provider the editor uses, and the step that turns a
// picked route into poster pieces.
//
// getNetworkProvider() combines the bundled sample networks (always there, no key) with live
// Transitland data from our /api routes (when the server has a key); see app-provider.ts.

import type { HexColor } from '@/domain/geo';
import type { CallOptions, RouteSummary } from '@/domain/network';
import type { PosterRoute, PosterStop } from '@/domain/poster';
import { createAppProvider, type AppNetworkProvider } from './app-provider';
import { createLiveProvider } from './live-provider';
import { createSampleProvider } from './sample-provider';
import { offLineStopIds, toPosterRoute, toPosterStops } from './to-poster';

export type {
  AppNetworkProvider,
  AreaSystemsResult,
  LiveStatus,
  NetworkSearchResult,
  PlaceSearchOptions,
  PlaceSearchResult,
} from './app-provider';
export { LIVE_OFF_NOTICE } from './app-provider';
export type { ListedRoute } from './route-city';

let shared: AppNetworkProvider | undefined;

/** The app's network data provider (one per page, so its caches are shared). */
export function getNetworkProvider(): AppNetworkProvider {
  shared ??= createAppProvider(createLiveProvider(), createSampleProvider());
  return shared;
}

/** A picked route, ready for the poster. */
export interface LoadedRoute {
  route: PosterRoute;
  /** Its stops in order along it, platforms merged; add them with mergePosterStops. */
  stops: PosterStop[];
  /**
   * Ids (of `stops`) of the stops off the line the poster draws for this route: on a branch or
   * variant (offLineStopIds in to-poster.ts). The editor adds those stops hidden and tells the
   * user, who can show them. Empty when every stop is on the line.
   */
  offLineStopIds: string[];
}

/**
 * Loads a route's geometry and stops (in parallel) and converts them for the poster.
 * `color` is used when the feed has none: pass pickRouteColor(route, poster's route colors).
 */
export async function loadPosterRoute(
  route: RouteSummary,
  color: HexColor,
  options: CallOptions & { provider?: AppNetworkProvider } = {},
): Promise<LoadedRoute> {
  const provider = options.provider ?? getNetworkProvider();
  const call: CallOptions = options.signal ? { signal: options.signal } : {};
  const [geometry, stops] = await Promise.all([
    provider.getRouteGeometry(route.id, call),
    provider.listStops(route.id, call),
  ]);
  const posterRoute = toPosterRoute(route, geometry, color);
  return {
    route: posterRoute,
    stops: toPosterStops(stops, route.id),
    offLineStopIds: offLineStopIds(posterRoute, stops),
  };
}
