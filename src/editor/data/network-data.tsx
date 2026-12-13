'use client';
// Which network data provider the editor uses. The editor calls the data layer's own API
// (src/data: useNetworks, useNetwork, useRoutes, loadPosterRoute, …) and passes it
// `{ provider: useNetworkProvider() }`. The app uses getNetworkProvider(); tests wrap the editor in
// <NetworkDataProvider> with a provider over fixture data (src/editor/testing/fixtures.ts).

import { createContext, useContext, type ReactNode } from 'react';
import { getNetworkProvider, type AppNetworkProvider } from '@/data/provider';

const ProviderContext = createContext<AppNetworkProvider | null>(null);

/** Supplies a network data provider to the editor (tests pass a fixture one). */
export function NetworkDataProvider({
  provider,
  children,
}: {
  provider: AppNetworkProvider;
  children: ReactNode;
}) {
  return <ProviderContext.Provider value={provider}>{children}</ProviderContext.Provider>;
}

/** The provider in use: the one from context, else the app's. */
export function useNetworkProvider(): AppNetworkProvider {
  return useContext(ProviderContext) ?? getNetworkProvider();
}
