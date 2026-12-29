// Shared plumbing for the /api route handlers: the per-client rate limit, strict query parsing,
// JSON responses with Cache-Control, and safe error bodies (apiErrorSchema).

import { z } from 'zod';
import { NetworkError, type ApiError, type NetworkErrorCode } from '@/domain/network';
import { clientKey, SHARED_CLIENT, type TrustProxy } from './client-address';
import type { PlacesService } from './geoapify/service';
import type { RateLimiter } from './rate-limit';
import type { TransitlandService, UpstreamCall } from './transitland/service';
import { BudgetError } from './upstream-budget';

/** What the handlers need. Built once per server process (context.ts), or by tests. */
export interface ApiContext {
  /** Null when the server has no TRANSITLAND_API_KEY: live routes answer 503 'unavailable'. */
  service: TransitlandService | null;
  /** Null when the server has no GEOAPIFY_API_KEY: /api/places answers 503 'unavailable'. */
  places: PlacesService | null;
  /**
   * Requests per client, cached answers included (upstream calls have their own budget). Null
   * on the development server only: no per-client limits there (context.ts).
   */
  limiter: RateLimiter | null;
  /** Which proxy headers name the client (client-address.ts). */
  trustProxy: TrustProxy;
  log: (message: string) => void;
}

const STATUS: Readonly<Record<NetworkErrorCode, number>> = {
  'invalid-input': 400,
  'not-found': 404,
  unavailable: 503,
  'rate-limited': 429,
  timeout: 504,
  upstream: 502,
};

export const NO_KEY_MESSAGE =
  'Live data is unavailable: this server has no Transitland key. The sample networks still work.';

export const NO_PLACES_KEY_MESSAGE =
  'Place search is unavailable: this server has no Geoapify key. You can still move the map by hand.';

/** Where a route's answers come from, and what to say when this server cannot ask it. */
export interface ApiSource<S> {
  /** The service, or null when the server has no key for it. */
  service: (context: ApiContext) => S | null;
  /** The 503 'unavailable' message when there is no service. */
  noKeyMessage: string;
  /** Its name, for the message when its data breaks our contract. */
  name: string;
}

export const TRANSITLAND: ApiSource<TransitlandService> = {
  service: (context) => context.service,
  noKeyMessage: NO_KEY_MESSAGE,
  name: 'Transitland',
};

export const GEOAPIFY: ApiSource<PlacesService> = {
  service: (context) => context.places,
  noKeyMessage: NO_PLACES_KEY_MESSAGE,
  name: 'Place search',
};

/**
 * Sent with every API answer: browsers give it only to our own pages, so another site cannot
 * load it as an image, script or other resource.
 */
export const RESOURCE_POLICY = { 'cross-origin-resource-policy': 'same-origin' } as const;

/** An error body with the right status (or `status`). Never cached. */
export function errorResponse(
  error: NetworkError,
  retryAfterSeconds?: number,
  status: number = STATUS[error.code],
): Response {
  const body: ApiError = { error: { code: error.code, message: error.message.slice(0, 300) } };
  const headers: Record<string, string> = { 'cache-control': 'no-store', ...RESOURCE_POLICY };
  const retry =
    retryAfterSeconds ?? (error instanceof BudgetError ? error.retryAfterSeconds : null);
  if (retry !== null) headers['retry-after'] = String(retry);
  return Response.json(body, { status, headers });
}

/**
 * True when a browser says that another site sent this request (Sec-Fetch-Site). Such a site
 * could make each of its visitors' browsers spend our Transitland budget, every one under its
 * own address, so the per-client limits would not stop it. A request without the header (an
 * old browser, a script) passes: the rate limits still apply to it.
 */
export function isCrossSite(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  return site === 'cross-site' || site === 'same-site';
}

/**
 * The Cache-Control for a 200: browsers keep it for up to an hour and shared caches (a CDN) for
 * `maxAgeSeconds`, serving a stale copy while they refresh it. 0 means nobody keeps it.
 */
export function cacheControl(maxAgeSeconds: number): string {
  if (!(maxAgeSeconds > 0)) return 'private, no-store';
  const browser = Math.min(maxAgeSeconds, 3600);
  return `public, max-age=${browser}, s-maxage=${maxAgeSeconds}, stale-while-revalidate=${maxAgeSeconds}`;
}

/** A 200 JSON body (already serialized) with cacheControl(maxAgeSeconds). */
export function jsonResponse(json: string, maxAgeSeconds: number): Response {
  return new Response(json, {
    headers: {
      'content-type': 'application/json',
      'cache-control': cacheControl(maxAgeSeconds),
      ...RESOURCE_POLICY,
    },
  });
}

/**
 * The query string checked against `schema`, a strict object: unknown parameters and repeated
 * ones are refused. Throws NetworkError('invalid-input').
 */
export function parseQuery<T>(request: Request, schema: z.ZodType<T>): T {
  const params = new URL(request.url).searchParams;
  const names = [...params.keys()];
  if (new Set(names).size !== names.length) {
    throw new NetworkError('invalid-input', 'A query parameter appears twice.');
  }
  const result = schema.safeParse(Object.fromEntries(params));
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new NetworkError('invalid-input', `Bad request. ${where}${issue?.message ?? ''}`.trim());
  }
  return result.data;
}

export interface ApiRoute<Q, V extends object, B, S = TransitlandService> {
  /** Where the answers come from (TRANSITLAND or GEOAPIFY). */
  source: ApiSource<S>;
  /** The allowed query parameters (a z.strictObject). */
  query: z.ZodType<Q>;
  /** The response body's contract; checked once per answer before sending. */
  body: z.ZodType<B>;
  /** Seconds a shared cache may keep this answer (0: nobody may). */
  cacheSeconds: number | ((value: V) => number);
  /**
   * The answer, from the service. Cached answers come back as the same object, so its checked
   * and serialized body is kept beside it (a WeakMap) and not checked again on every hit.
   */
  load: (service: S, query: Q, call: UpstreamCall) => Promise<V>;
  /** The response body for an answer. */
  toBody: (value: V) => B;
}

// Answers the service caches → their checked JSON. Weak: it goes when the cache drops the answer.
const serialized = new WeakMap<object, string>();

/**
 * Runs one live API request: refuse other sites (isCrossSite), rate limit, then input check (so
 * bad input is a 400 even without a key), then the source's key check, then the work, charged to
 * this client. Every failure becomes a safe
 * error body.
 *
 * A request from SHARED_CLIENT (the server cannot tell who sent it) skips the per-client limits:
 * one bucket for everyone would let one script block every user. Everyone's upstream bucket and
 * the daily budget still apply.
 */
export async function runApiRoute<Q, V extends object, B, S>(
  request: Request,
  context: ApiContext,
  route: ApiRoute<Q, V, B, S>,
): Promise<Response> {
  if (isCrossSite(request)) {
    return errorResponse(
      new NetworkError('invalid-input', 'Only this site can use this API.'),
      undefined,
      403,
    );
  }
  const key = clientKey(request, context.trustProxy);
  const client = key === SHARED_CLIENT ? null : key;
  const limit = client === null ? undefined : context.limiter?.take(client);
  if (limit && !limit.ok) {
    return errorResponse(
      new NetworkError('rate-limited', 'Too many requests. Try again in a moment.'),
      limit.retryAfterSeconds,
    );
  }
  try {
    const query = parseQuery(request, route.query);
    const service = route.source.service(context);
    if (!service) throw new NetworkError('unavailable', route.source.noKeyMessage);
    const value = await route.load(service, query, { client });
    let json = serialized.get(value);
    if (json === undefined) {
      const body = route.body.safeParse(route.toBody(value));
      if (!body.success) {
        context.log(`response failed its schema at ${body.error.issues[0]?.path.join('.') ?? '?'}`);
        throw new NetworkError('upstream', `${route.source.name} sent data we could not use.`);
      }
      json = JSON.stringify(body.data);
      serialized.set(value, json);
    }
    const seconds =
      typeof route.cacheSeconds === 'function' ? route.cacheSeconds(value) : route.cacheSeconds;
    return jsonResponse(json, seconds);
  } catch (error) {
    if (error instanceof NetworkError) return errorResponse(error);
    context.log(`unexpected ${error instanceof Error ? error.name : 'error'}`);
    return errorResponse(new NetworkError('upstream', 'Something went wrong. Try again later.'));
  }
}
