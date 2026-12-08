// Agent A (data) owns this file. PLACEHOLDER: replace the body, keep the exported signature.
//
// The one provider the editor uses. The real one combines the bundled sample networks (always
// there, no key) with the live Transitland data from our /api routes (when the server has a key),
// and caches results in memory.

import type { NetworkProvider } from '@/domain/network';

const emptyProvider: NetworkProvider = {
  source: 'sample',
  listNetworks: () => Promise.resolve([]),
  listRoutes: () => Promise.resolve([]),
  getRouteGeometry: (routeId) =>
    Promise.reject(new Error(`No data provider yet (route ${routeId}).`)),
  listStops: () => Promise.resolve([]),
};

/** The app's network data provider (one per page). */
export function getNetworkProvider(): NetworkProvider {
  return emptyProvider;
}
