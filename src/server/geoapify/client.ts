// The one place that calls Geoapify. Geoapify takes its key only as the `apiKey` query
// parameter, so the request URL holds a secret: it is never logged, and redirects are refused
// (a redirect could send the URL elsewhere). Only the fixed host, the endpoints and the query
// parameters listed here, with a timeout and a size cap. Every failure becomes a NetworkError
// whose message is safe to show (never the upstream body, the URL or the key).

import { NetworkError } from '@/domain/network';
import { isTimeout, readCapped } from '../http';

export const GEOAPIFY_BASE_URL = 'https://api.geoapify.com/v1/geocode';

/** The only query parameters we send (the key is added by the client itself). */
export const GEOAPIFY_PARAMS = [
  'text',
  'lang',
  'limit',
  'format',
  'type',
  'filter',
  'bias',
] as const;
export type GeoapifyParam = (typeof GEOAPIFY_PARAMS)[number];
export type GeoapifyParams = Partial<Record<GeoapifyParam, string>>;

/** The only endpoint: place autocomplete. */
const ENDPOINT = /^autocomplete$/u;

/** Time to wait for one answer. Autocomplete usually answers in well under a second. */
export const DEFAULT_TIMEOUT_MS = 10_000;
/** Largest answer we read (20 results are about 30 KB). */
export const DEFAULT_MAX_BYTES = 1024 * 1024;

export interface GeoapifyClientOptions {
  apiKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Where failures are reported. Messages never contain the key or a URL. */
  log?: (message: string) => void;
}

export interface GeoapifyClient {
  /** GETs `endpoint` with `params` and returns the parsed JSON (still unchecked). */
  get(endpoint: string, params?: GeoapifyParams): Promise<unknown>;
}

const MESSAGES = {
  unavailable: 'Place search is unavailable right now. You can still move the map by hand.',
  rateLimited: 'Place search is busy. Try again in a minute.',
  timeout: 'Place search took too long to answer. Try again.',
  network: 'Could not reach place search. Try again later.',
  unreadable: 'Place search sent an answer we could not read. Try again later.',
} as const;

/** The NetworkError for a non-2xx HTTP status. */
export function errorForStatus(status: number): NetworkError {
  if (status === 401 || status === 403) {
    return new NetworkError('unavailable', MESSAGES.unavailable);
  }
  if (status === 429) return new NetworkError('rate-limited', MESSAGES.rateLimited);
  if (status === 408 || status === 504) return new NetworkError('timeout', MESSAGES.timeout);
  return new NetworkError(
    'upstream',
    `Place search had a problem (HTTP ${status}). Try again later.`,
  );
}

export function createGeoapifyClient(options: GeoapifyClientOptions): GeoapifyClient {
  const {
    apiKey,
    fetch: fetchImpl = globalThis.fetch,
    baseUrl = GEOAPIFY_BASE_URL,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    log = (message: string) => console.warn(`[geoapify] ${message}`),
  } = options;
  const allowed = new Set<string>(GEOAPIFY_PARAMS);

  return {
    async get(endpoint, params = {}) {
      if (!ENDPOINT.test(endpoint)) {
        throw new NetworkError('invalid-input', 'Unknown place request.');
      }
      const url = new URL(`${baseUrl}/${endpoint}`);
      for (const [name, value] of Object.entries(params)) {
        if (!allowed.has(name)) throw new NetworkError('invalid-input', 'Unknown place request.');
        if (value !== undefined) url.searchParams.set(name, value);
      }
      url.searchParams.set('apiKey', apiKey);

      let response: Response;
      try {
        response = await fetchImpl(url, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
          // The URL holds the key: never follow it anywhere else.
          redirect: 'error',
          cache: 'no-store',
        });
      } catch (error) {
        if (isTimeout(error)) {
          log(`${endpoint}: timed out after ${timeoutMs} ms`);
          throw new NetworkError('timeout', MESSAGES.timeout);
        }
        log(`${endpoint}: request failed`);
        throw new NetworkError('upstream', MESSAGES.network);
      }

      if (!response.ok) {
        // Drop the body unread: it may echo the request, key included.
        await response.body?.cancel().catch(() => undefined);
        log(
          `${endpoint}: HTTP ${response.status}${response.status === 401 ? ' (check GEOAPIFY_API_KEY)' : ''}`,
        );
        throw errorForStatus(response.status);
      }

      let text: string;
      try {
        text = await readCapped(response, maxBytes);
      } catch (error) {
        if (isTimeout(error)) {
          log(`${endpoint}: timed out while reading`);
          throw new NetworkError('timeout', MESSAGES.timeout);
        }
        log(`${endpoint}: answer too large or cut off`);
        throw new NetworkError('upstream', MESSAGES.unreadable);
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        log(`${endpoint}: answer is not JSON`);
        throw new NetworkError('upstream', MESSAGES.unreadable);
      }
    },
  };
}
