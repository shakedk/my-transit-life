'use client';
// Agent A (data) owns this file. React hooks over getNetworkProvider(): each starts a request
// when its input changes, cancels the previous one (AbortSignal, so a slow old answer never
// replaces a newer one) and returns its state. The editor (agent C) uses them in the network,
// route and stop pickers.
//
//   useNetworks(search)     networks for a search (debounced); `notice` says when live data is off
//   useNetwork(networkId)   one network with its full license credit (for poster.networks)
//   useRoutes(networkId)    a network's routes, sorted for display, with their cities if known
//   useRouteLists(ids, area) the routes of several networks at once (in an area, when given);
//                           one that fails is listed
//                           in `failed`, the others still show
//   useStops(routeId)       a route's stops in order along it
//   useLiveStatus()         'checking' | 'available' | 'unavailable' | 'unreachable'
//   usePlaces(text)         places for a search (debounced), with the credit to show; idle under
//                           2 characters; `notice` says when place search is off
//   useAreaSystems(bbox)    transit systems in the map area (debounced; one request per 0.01°
//                           grid cell), local first; idle while null; `notice` when live is off
//
// Every hook takes an optional `{ provider }` (tests pass their own); by default it is
// getNetworkProvider(). `{ retry }` is a counter: bump it (a "Try again" button) to load again.

import { useCallback, useEffect, useState } from 'react';
import {
  formatNear,
  parseNear,
  roundNear,
  formatBbox,
  parseBboxKey,
  roundBboxOutward,
  type AreaSystem,
  type Bbox,
  type Place,
} from '@/domain/area';
import { NetworkError, type NetworkSummary, type StopSummary } from '@/domain/network';
import { normalizePlaceSearch } from './live-provider';
import {
  getNetworkProvider,
  type AppNetworkProvider,
  type ListedRoute,
  type LiveStatus,
} from './provider';

/**
 * A request's state. `error` is a message safe to show (NetworkError.message). On success,
 * `notice` (when present) is a sentence to show beside the data, such as "live data is off,
 * showing the samples".
 */
export type AsyncState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T; notice?: string }
  | { status: 'error'; error: string };

export interface HookOptions {
  provider?: AppNetworkProvider;
  /** Change it to load again, for example after an error (starts at 0). */
  retry?: number;
}

/** How long useNetworks and usePlaces wait after the last keystroke before searching. */
export const SEARCH_DEBOUNCE_MS = 250;
/** How long useAreaSystems waits after the map stops moving before asking. */
export const AREA_DEBOUNCE_MS = 400;

const IDLE: AsyncState<never> = { status: 'idle' };
const LOADING: AsyncState<never> = { status: 'loading' };

/** What a load returns: data, and maybe a notice for the user. */
interface Loaded<T> {
  data: T;
  notice?: string | null;
}

/** A message safe to show for any failure. */
export function errorMessage(error: unknown): string {
  return error instanceof NetworkError
    ? error.message
    : 'Something went wrong while loading transit data. Try again.';
}

/** The request key for attempt `retry` (null stays null: nothing to load). */
function attempt(key: string | null, retry = 0): string | null {
  return key === null || retry === 0 ? key : `${key}#${retry}`;
}

/**
 * Runs `load` whenever `key` (or `load`) changes, after `delayMs`, cancelling the run before.
 * A null key means "nothing to load" (idle). The state of an old key is never shown for a new
 * one: until the new answer comes, it is 'loading'.
 */
function useAsync<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<Loaded<T>>,
  delayMs = 0,
): AsyncState<T> {
  const [result, setResult] = useState<{ key: string; state: AsyncState<T> } | null>(null);

  useEffect(() => {
    if (key === null) return undefined;
    const controller = new AbortController();
    const settle = (state: AsyncState<T>) => {
      if (!controller.signal.aborted) setResult({ key, state });
    };
    const timer = setTimeout(() => {
      load(controller.signal).then(
        ({ data, notice }) => {
          settle(notice ? { status: 'success', data, notice } : { status: 'success', data });
        },
        (error: unknown) => settle({ status: 'error', error: errorMessage(error) }),
      );
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, load, delayMs]);

  if (key === null) return IDLE;
  return result?.key === key ? result.state : LOADING;
}

/** Networks matching `search` (debounced): live ones first, then the samples. */
export function useNetworks(
  search: string,
  options: HookOptions = {},
): AsyncState<NetworkSummary[]> {
  const provider = options.provider ?? getNetworkProvider();
  const query = search.trim();
  const load = useCallback(
    async (signal: AbortSignal): Promise<Loaded<NetworkSummary[]>> => {
      const { networks, notice } = await provider.searchNetworks(query, { signal });
      return { data: networks, notice };
    },
    [provider, query],
  );
  return useAsync(attempt(query.toLowerCase(), options.retry), load, SEARCH_DEBOUNCE_MS);
}

/** One network with its full credit (use it for poster.networks), or idle while null. */
export function useNetwork(
  networkId: string | null,
  options: HookOptions = {},
): AsyncState<NetworkSummary> {
  const provider = options.provider ?? getNetworkProvider();
  const load = useCallback(
    async (signal: AbortSignal) => ({
      data: await provider.getNetwork(networkId ?? '', { signal }),
    }),
    [provider, networkId],
  );
  return useAsync(attempt(networkId, options.retry), load);
}

/** All routes of a network, or idle while `networkId` is null. */
export function useRoutes(
  networkId: string | null,
  options: HookOptions = {},
): AsyncState<ListedRoute[]> {
  const provider = options.provider ?? getNetworkProvider();
  const load = useCallback(
    async (signal: AbortSignal) => ({
      data: await provider.listRoutes(networkId ?? '', { signal }),
    }),
    [provider, networkId],
  );
  return useAsync(attempt(networkId, options.retry), load);
}

/** The route lists of several networks: each network's list, and the networks that failed. */
export interface RouteLists {
  lists: ReadonlyMap<string, ListedRoute[]>;
  failed: string[];
}

/**
 * The routes of several networks (the provider caches each list), or idle while `networkIds` is
 * empty. A network whose list fails is in `failed`; the state is an error only when all fail.
 */
export function useRouteLists(
  networkIds: readonly string[],
  options: HookOptions & { area?: Bbox | null | undefined } = {},
): AsyncState<RouteLists> {
  const provider = options.provider ?? getNetworkProvider();
  const ids = [...new Set(networkIds)].toSorted().join(' ');
  // Rounded to the server's grid: a tiny map move asks nothing new.
  const areaKey = options.area ? formatBbox(roundBboxOutward(options.area)) : null;
  const load = useCallback(
    async (signal: AbortSignal): Promise<Loaded<RouteLists>> => {
      const wanted = ids.split(' ');
      const area = areaKey ? parseBboxKey(areaKey) : undefined;
      const settled = await Promise.allSettled(
        wanted.map((id) => provider.listRoutes(id, { signal, area })),
      );
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const lists = new Map<string, ListedRoute[]>();
      const failed: string[] = [];
      let firstError: unknown = null;
      settled.forEach((result, i) => {
        const id = wanted[i] ?? '';
        if (result.status === 'fulfilled') lists.set(id, result.value);
        else {
          failed.push(id);
          firstError ??= result.reason;
        }
      });
      if (lists.size === 0) throw firstError;
      return { data: { lists, failed } };
    },
    [provider, ids, areaKey],
  );
  return useAsync(attempt(ids === '' ? null : `${ids}|${areaKey ?? ''}`, options.retry), load);
}

/** A route's stops in order along it, or idle while `routeId` is null. */
export function useStops(
  routeId: string | null,
  options: HookOptions = {},
): AsyncState<StopSummary[]> {
  const provider = options.provider ?? getNetworkProvider();
  const load = useCallback(
    async (signal: AbortSignal) => ({
      data: await provider.listStops(routeId ?? '', { signal }),
    }),
    [provider, routeId],
  );
  return useAsync(attempt(routeId, options.retry), load);
}

/** Whether live Transitland data can be used: 'checking' until the server answers. */
export function useLiveStatus(options: HookOptions = {}): LiveStatus | 'checking' {
  const provider = options.provider ?? getNetworkProvider();
  const load = useCallback(
    async (signal: AbortSignal) => ({ data: await provider.liveStatus({ signal }) }),
    [provider],
  );
  const state = useAsync('live', load);
  if (state.status === 'success') return state.data;
  return state.status === 'error' ? 'unreachable' : 'checking';
}

/** Places found, and the credit to show with them (null for the built-in sample places). */
export interface PlaceResults {
  places: Place[];
  attribution: string | null;
}

/** Places for `text` (debounced), or idle under 2 characters. */
export function usePlaces(
  text: string,
  options: HookOptions & { lang?: string; near?: readonly [number, number] | null } = {},
): AsyncState<PlaceResults> {
  const provider = options.provider ?? getNetworkProvider();
  const query = normalizePlaceSearch(text);
  const { lang } = options;
  // On the grid, so small pans do not search again.
  const nearKey = options.near ? formatNear(roundNear(options.near)) : null;
  const load = useCallback(
    async (signal: AbortSignal): Promise<Loaded<PlaceResults>> => {
      const near = nearKey ? parseNear(nearKey) : null;
      const { places, attribution, notice } = await provider.searchPlaces(query, {
        signal,
        ...(lang ? { lang } : {}),
        ...(near ? { near } : {}),
      });
      return { data: { places, attribution }, notice };
    },
    [provider, query, lang, nearKey],
  );
  const key = query.length < 2 ? null : `${lang ?? '-'} ${nearKey ?? '-'} ${query.toLowerCase()}`;
  return useAsync(attempt(key, options.retry), load, SEARCH_DEBOUNCE_MS);
}

/**
 * The transit systems in the map area `bbox` (debounced), local first, or idle while null.
 * Views inside the same 0.01° grid cells share one request (the first view in those cells is
 * the one sent; the server rounds it to the same cells). A bad or too big area is an error state
 * whose message says so (zoom in).
 */
export function useAreaSystems(
  bbox: Bbox | null,
  options: HookOptions = {},
): AsyncState<AreaSystem[]> {
  const provider = options.provider ?? getNetworkProvider();
  const key = bbox ? formatBbox(roundBboxOutward(bbox)) : null;
  // The view to send for this key, kept while the key stays the same, so a new array for the
  // same cells does not start a new request.
  const [sent, setSent] = useState({ key, bbox });
  if (sent.key !== key) setSent({ key, bbox });
  const view = sent.key === key ? sent.bbox : bbox;
  const load = useCallback(
    async (signal: AbortSignal): Promise<Loaded<AreaSystem[]>> => {
      if (!view) return { data: [] };
      const { systems, notice } = await provider.getAreaSystems(view, { signal });
      return { data: systems, notice };
    },
    [provider, view],
  );
  return useAsync(attempt(key, options.retry), load, AREA_DEBOUNCE_MS);
}
