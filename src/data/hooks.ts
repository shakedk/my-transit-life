'use client';
// Agent A (data) owns this file. PLACEHOLDER: replace the bodies, keep the exported signatures.
//
// React hooks over getNetworkProvider(): each starts a request when its input changes, cancels
// the previous one (AbortSignal) and returns its state. The editor (agent C) uses them in the
// network and route pickers.

import type { NetworkSummary, RouteSummary, StopSummary } from '@/domain/network';

/** A request's state. `error` is a message safe to show (NetworkError.message). */
export type AsyncState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: string };

/** Networks matching `search` (debounced by the hook). */
export function useNetworks(_search: string): AsyncState<NetworkSummary[]> {
  return { status: 'idle' };
}

/** All routes of a network, or idle while `networkId` is null. */
export function useRoutes(_networkId: string | null): AsyncState<RouteSummary[]> {
  return { status: 'idle' };
}

/** A route's stops in order along it, or idle while `routeId` is null. */
export function useStops(_routeId: string | null): AsyncState<StopSummary[]> {
  return { status: 'idle' };
}
