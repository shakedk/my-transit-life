// The one place that calls Transitland. It sends the server-only key in the `apikey` header,
// only to the endpoints and query parameters listed here, with a timeout, and turns every
// failure into a NetworkError whose message is safe to show (never the upstream body, the URL
// or the key). Log lines name the endpoint only.

import { NetworkError } from '@/domain/network';

export const TRANSITLAND_BASE_URL = 'https://transit.land/api/v2/rest';

/** The only query parameters we ever send to Transitland. */
export const UPSTREAM_PARAMS = [
  'search',
  'limit',
  'after',
  'onestop_id',
  'operator_onestop_id',
  'feed_onestop_id',
  'include_geometry',
  'bbox',
] as const;
export type UpstreamParam = (typeof UPSTREAM_PARAMS)[number];
export type UpstreamParams = Partial<Record<UpstreamParam, string>>;

/** The only endpoints: three lists, and one route by its numeric id. */
const ENDPOINT = /^(?:operators|routes|feeds|routes\/\d{1,15})$/u;

/** Default time to wait for one answer. Transitland usually takes 1 to 5 seconds. */
export const DEFAULT_TIMEOUT_MS = 15_000;
/** Largest answer we read (a route list page with geometry is about 1 MB). */
export const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

export interface TransitlandClientOptions {
  apiKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Where failures are reported. Messages never contain the key or a URL. */
  log?: (message: string) => void;
}

export interface TransitlandClient {
  /** GETs `endpoint` with `params` and returns the parsed JSON (still unchecked). */
  get(endpoint: string, params?: UpstreamParams): Promise<unknown>;
}

const MESSAGES = {
  unavailable: 'Live data is unavailable right now. The sample networks still work.',
  notFound: 'Transitland has no such record.',
  rateLimited: 'Transitland is busy (too many requests). Try again in a minute.',
  timeout: 'Transitland took too long to answer. Try again.',
  network: 'Could not reach Transitland. Try again later.',
  unreadable: 'Transitland sent an answer we could not read. Try again later.',
} as const;

/** The NetworkError for a non-2xx HTTP status. */
export function errorForStatus(status: number): NetworkError {
  if (status === 401 || status === 403)
    return new NetworkError('unavailable', MESSAGES.unavailable);
  if (status === 404) return new NetworkError('not-found', MESSAGES.notFound);
  if (status === 429) return new NetworkError('rate-limited', MESSAGES.rateLimited);
  if (status === 408 || status === 504) return new NetworkError('timeout', MESSAGES.timeout);
  return new NetworkError(
    'upstream',
    `Transitland had a problem (HTTP ${status}). Try again later.`,
  );
}

function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error
    ? error.name === 'TimeoutError'
    : false;
}

/** The body as text, refusing more than `maxBytes`. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RangeError('too large');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    // Chunks arrive one after the other: there is nothing to run in parallel here.
    // oxlint-disable-next-line no-await-in-loop
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) break;
    chunks.push(value);
  }
  if (total > maxBytes) {
    await reader.cancel();
    throw new RangeError('too large');
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export function createTransitlandClient(options: TransitlandClientOptions): TransitlandClient {
  const {
    apiKey,
    fetch: fetchImpl = globalThis.fetch,
    baseUrl = TRANSITLAND_BASE_URL,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    log = (message: string) => console.warn(`[transitland] ${message}`),
  } = options;
  const allowed = new Set<string>(UPSTREAM_PARAMS);

  return {
    async get(endpoint, params = {}) {
      if (!ENDPOINT.test(endpoint)) {
        throw new NetworkError('invalid-input', 'Unknown data request.');
      }
      // A label for logs: the endpoint without ids.
      const label = endpoint.replace(/\d+$/u, ':id');
      const url = new URL(`${baseUrl}/${endpoint}`);
      for (const [name, value] of Object.entries(params)) {
        if (!allowed.has(name)) throw new NetworkError('invalid-input', 'Unknown data request.');
        if (value !== undefined) url.searchParams.set(name, value);
      }

      let response: Response;
      try {
        response = await fetchImpl(url, {
          headers: { apikey: apiKey, accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
          // A redirect would carry the apikey header to wherever it points: refuse them.
          redirect: 'error',
          cache: 'no-store',
        });
      } catch (error) {
        if (isTimeout(error)) {
          log(`${label}: timed out after ${timeoutMs} ms`);
          throw new NetworkError('timeout', MESSAGES.timeout);
        }
        log(`${label}: request failed`);
        throw new NetworkError('upstream', MESSAGES.network);
      }

      if (!response.ok) {
        // Drop the body unread: it may echo the request.
        await response.body?.cancel().catch(() => undefined);
        log(
          `${label}: HTTP ${response.status}${response.status === 401 ? ' (check TRANSITLAND_API_KEY)' : ''}`,
        );
        throw errorForStatus(response.status);
      }

      let text: string;
      try {
        text = await readCapped(response, maxBytes);
      } catch (error) {
        if (isTimeout(error)) {
          log(`${label}: timed out while reading`);
          throw new NetworkError('timeout', MESSAGES.timeout);
        }
        log(`${label}: answer too large or cut off`);
        throw new NetworkError('upstream', MESSAGES.unreadable);
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        log(`${label}: answer is not JSON`);
        throw new NetworkError('upstream', MESSAGES.unreadable);
      }
    },
  };
}
