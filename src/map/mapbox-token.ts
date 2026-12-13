// Is the Mapbox token usable? One style request per token and page load tells us: 200 means
// yes; 401 or 403 means Mapbox refused it (revoked, mistyped, or not allowed on this site), so
// Mapbox styles are not offered and a Mapbox poster draws its fallback color instead of a broken
// map. A network failure is not cached (it may be brief): the next check asks again. Secret
// tokens (`sk.`) are refused without a request: they must never be used in a browser.

import { useEffect, useState } from 'react';

export type MapboxStatus =
  /** No token configured. */
  | { state: 'missing' }
  /** The check is running. */
  | { state: 'checking' }
  | { state: 'valid' }
  /** Mapbox refused the token: never draw Mapbox. */
  | { state: 'rejected'; reason: string }
  /** Mapbox could not be reached (offline, blocked): try again later. */
  | { state: 'unreachable'; reason: string };

/** The one style the check reads (small, public, and every account may read it). */
export const MAPBOX_CHECK_URL = 'https://api.mapbox.com/styles/v1/mapbox/light-v11';
const CHECK_TIMEOUT_MS = 8000;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The last answer per token (unreachable ones are asked again), and checks in flight. */
const settled = new Map<string, MapboxStatus>();
const pending = new Map<string, Promise<MapboxStatus>>();
const listeners = new Set<() => void>();

function settle(token: string, status: MapboxStatus): MapboxStatus {
  settled.set(token, status);
  for (const listener of listeners) listener();
  return status;
}

/** What is known now, without asking: missing, the cached answer, or checking. */
export function mapboxStatusNow(token: string | null | undefined): MapboxStatus {
  if (!token) return { state: 'missing' };
  if (token.startsWith('sk.')) return secretToken();
  return settled.get(token) ?? { state: 'checking' };
}

function secretToken(): MapboxStatus {
  return {
    state: 'rejected',
    reason: 'The Mapbox token is a secret (sk.) token; a public (pk.) token is needed.',
  };
}

/**
 * Checks the token with one style request (cached per token once Mapbox answers yes or no).
 * Concurrent callers share one request.
 */
export function checkMapboxToken(
  token: string | null | undefined,
  options: { fetch?: Fetch } = {},
): Promise<MapboxStatus> {
  const now = mapboxStatusNow(token);
  if (!token || now.state === 'missing' || now.state === 'valid' || now.state === 'rejected')
    return Promise.resolve(now);
  const inFlight = pending.get(token);
  if (inFlight) return inFlight;
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const run = async (): Promise<MapboxStatus> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    try {
      const url = `${MAPBOX_CHECK_URL}?access_token=${encodeURIComponent(token)}`;
      const response = await doFetch(url, {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'strict-origin-when-cross-origin',
      });
      if (response.ok) return settle(token, { state: 'valid' });
      if (response.status === 401) {
        return settle(token, {
          state: 'rejected',
          reason: 'Mapbox refused the token (401): it is revoked or mistyped.',
        });
      }
      if (response.status === 403) {
        return settle(token, {
          state: 'rejected',
          reason: 'Mapbox refused the token (403): it is not allowed on this site.',
        });
      }
      return settle(token, {
        state: 'unreachable',
        reason: `Mapbox answered ${response.status}: try again later.`,
      });
    } catch {
      return settle(token, { state: 'unreachable', reason: 'Mapbox could not be reached.' });
    } finally {
      clearTimeout(timer);
      pending.delete(token);
    }
  };
  const promise = run();
  pending.set(token, promise);
  return promise;
}

/**
 * The token's status, checked once on mount (React). Re-renders when the answer arrives.
 * `enabled: false` reports the cached status without asking (for posters that do not use
 * Mapbox).
 */
export function useMapboxStatus(
  token: string | null | undefined,
  options: { enabled?: boolean } = {},
): MapboxStatus {
  const enabled = options.enabled ?? true;
  const [, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    if (enabled) void checkMapboxToken(token);
    return () => {
      listeners.delete(listener);
    };
  }, [token, enabled]);
  return mapboxStatusNow(token);
}

/** A sentence for the style picker when Mapbox styles are not offered, or null. */
export function mapboxNote(status: MapboxStatus): string | null {
  if (status.state === 'rejected') return `Mapbox styles are unavailable. ${status.reason}`;
  if (status.state === 'unreachable') return `Mapbox styles are unavailable. ${status.reason}`;
  return null;
}

/** The token to hand to the map or the export: null unless Mapbox accepted it. */
export function usableMapboxToken(
  token: string | null | undefined,
  status: MapboxStatus = mapboxStatusNow(token),
): string | null {
  return token && status.state === 'valid' ? token : null;
}

/** Forgets every answer (tests). */
export function resetMapboxChecks(): void {
  settled.clear();
  pending.clear();
}
