'use client';
// ADAPTER between the editor and the data layer (agent A, src/data). The editor reads network data
// only through this file, so wiring it to A's final code is one place.
//
// It uses A's contract, not A's hooks:
//   - getNetworkProvider(): NetworkProvider   (src/data/provider.ts, the app's provider)
//   - toPosterRoute(route, geometry, color)   (src/data/to-poster.ts)
//   - toPosterStops(stops, routeId)           (src/data/to-poster.ts)
//   - AsyncState<T>                           (src/data/hooks.ts, the type only)
// The provider comes from React context (default: getNetworkProvider()), so browser tests and
// screenshots can pass a fixture provider. useNetworkSearch/useNetworkRoutes have the same
// signatures and states as A's useNetworks/useRoutes: the orchestrator may swap their bodies for
// A's hooks if preferred (then drop the debounce here if A's hook debounces too).

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AsyncState } from '@/data/hooks';
import { getNetworkProvider } from '@/data/provider';
import { toPosterRoute, toPosterStops } from '@/data/to-poster';
import type { HexColor } from '@/domain/geo';
import {
  NetworkError,
  type NetworkProvider,
  type NetworkSummary,
  type RouteSummary,
} from '@/domain/network';
import type { PosterRoute, PosterStop } from '@/domain/poster';

export type { AsyncState };

const ProviderContext = createContext<NetworkProvider | null>(null);

/** Supplies a NetworkProvider to the editor (tests pass a fixture one). */
export function NetworkDataProvider({
  provider,
  children,
}: {
  provider: NetworkProvider;
  children: ReactNode;
}) {
  return <ProviderContext.Provider value={provider}>{children}</ProviderContext.Provider>;
}

/** The provider in use: the one from context, else the app's. */
export function useNetworkProvider(): NetworkProvider {
  return useContext(ProviderContext) ?? getNetworkProvider();
}

/** A message safe to show for a failed call. */
export function dataErrorMessage(error: unknown): string {
  if (error instanceof NetworkError) return error.message;
  return 'Something went wrong while loading network data. Please try again.';
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** `value`, but only after it has stopped changing for `ms`. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Runs `load` whenever `key` changes (null = idle), cancels the previous run, and returns its
 * state. `load` must only depend on `key` and `provider`.
 */
function useProviderQuery<T>(
  key: string | null,
  load: (provider: NetworkProvider, key: string, signal: AbortSignal) => Promise<T>,
  retry: number,
): AsyncState<T> {
  const provider = useNetworkProvider();
  // Results are tagged with the request they answer, so a new key (or a retry) reads as loading
  // until its own answer arrives, without setting state synchronously in the effect.
  const requestId = key === null ? null : `${retry}:${key}`;
  const [result, setResult] = useState<{ id: string; value: AsyncState<T> } | null>(null);
  useEffect(() => {
    if (key === null || requestId === null) return undefined;
    const controller = new AbortController();
    load(provider, key, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setResult({ id: requestId, value: { status: 'success', data } });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setResult({ id: requestId, value: { status: 'error', error: dataErrorMessage(error) } });
      },
    );
    return () => controller.abort();
  }, [key, requestId, load, provider]);
  if (requestId === null) return { status: 'idle' };
  return result?.id === requestId ? result.value : { status: 'loading' };
}

/** How long the network search waits after the last keystroke. */
export const SEARCH_DEBOUNCE_MS = 250;

const listNetworks = (provider: NetworkProvider, search: string, signal: AbortSignal) =>
  provider.listNetworks(search, { signal });

/** Networks matching `search` (debounced). An empty search lists the featured/sample ones. */
export function useNetworkSearch(search: string, retry = 0): AsyncState<NetworkSummary[]> {
  const settled = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS);
  return useProviderQuery(settled, listNetworks, retry);
}

const listRoutes = (provider: NetworkProvider, networkId: string, signal: AbortSignal) =>
  provider.listRoutes(networkId, { signal });

/** Every route of a network, or idle while `networkId` is null. */
export function useNetworkRoutes(networkId: string | null, retry = 0): AsyncState<RouteSummary[]> {
  return useProviderQuery(networkId, listRoutes, retry);
}

/** A route ready for the poster: its geometry and stops, converted by A's to-poster helpers. */
export async function loadRouteForPoster(
  provider: NetworkProvider,
  route: RouteSummary,
  color: HexColor,
  signal?: AbortSignal,
): Promise<{ route: PosterRoute; stops: PosterStop[] }> {
  const options = signal ? { signal } : {};
  const [geometry, stops] = await Promise.all([
    provider.getRouteGeometry(route.id, options),
    provider.listStops(route.id, options),
  ]);
  return { route: toPosterRoute(route, geometry, color), stops: toPosterStops(stops, route.id) };
}
