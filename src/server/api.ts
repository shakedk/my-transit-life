// Shared plumbing for the /api route handlers: the per-client rate limit, strict query parsing,
// JSON responses with Cache-Control, and safe error bodies (apiErrorSchema).

import { z } from 'zod';
import { NetworkError, type ApiError, type NetworkErrorCode } from '@/domain/network';
import type { RateLimiter } from './rate-limit';
import type { TransitlandService } from './transitland/service';

/** What the handlers need. Built once per server process (context.ts), or by tests. */
export interface ApiContext {
  /** Null when the server has no TRANSITLAND_API_KEY: live routes answer 503 'unavailable'. */
  service: TransitlandService | null;
  /** Requests per client address. */
  limiter: RateLimiter;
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

/**
 * The client's address for the rate limit: the first X-Forwarded-For hop (set by the hosting
 * platform's proxy), else X-Real-IP, else one shared bucket. Behind no proxy a client can fake
 * these headers; the shared upstream budget still caps what reaches Transitland.
 */
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const real = request.headers.get('x-real-ip')?.trim();
  return (forwarded || real || 'unknown').slice(0, 64);
}

/** An error body with the right status. Never cached. */
export function errorResponse(error: NetworkError, retryAfterSeconds?: number): Response {
  const body: ApiError = { error: { code: error.code, message: error.message.slice(0, 300) } };
  const headers = new Headers({ 'cache-control': 'no-store' });
  if (retryAfterSeconds !== undefined) headers.set('retry-after', String(retryAfterSeconds));
  return Response.json(body, { status: STATUS[error.code], headers });
}

/**
 * A 200 JSON body that browsers keep for up to an hour and shared caches (a CDN) for
 * `maxAgeSeconds`, serving a stale copy while they refresh it.
 */
export function jsonResponse(body: unknown, maxAgeSeconds: number): Response {
  const browser = Math.min(maxAgeSeconds, 3600);
  return Response.json(body, {
    headers: {
      'cache-control': `public, max-age=${browser}, s-maxage=${maxAgeSeconds}, stale-while-revalidate=${maxAgeSeconds}`,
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

export interface ApiRoute<Q, B> {
  /** The allowed query parameters (a z.strictObject). */
  query: z.ZodType<Q>;
  /** The response body's contract; checked before sending. */
  body: z.ZodType<B>;
  /** Seconds a shared cache may keep a success. */
  cacheSeconds: number;
  run: (service: TransitlandService, query: Q) => Promise<B>;
}

/**
 * Runs one live API request: rate limit, then input check (so bad input is a 400 even without a
 * key), then the key check, then the work. Every failure becomes a safe error body.
 */
export async function runApiRoute<Q, B>(
  request: Request,
  context: ApiContext,
  route: ApiRoute<Q, B>,
): Promise<Response> {
  const limit = context.limiter.take(clientAddress(request));
  if (!limit.ok) {
    return errorResponse(
      new NetworkError('rate-limited', 'Too many requests. Try again in a moment.'),
      limit.retryAfterSeconds,
    );
  }
  try {
    const query = parseQuery(request, route.query);
    if (!context.service) throw new NetworkError('unavailable', NO_KEY_MESSAGE);
    const body = route.body.safeParse(await route.run(context.service, query));
    if (!body.success) {
      context.log(`response failed its schema at ${body.error.issues[0]?.path.join('.') ?? '?'}`);
      throw new NetworkError('upstream', 'Transitland sent data we could not use.');
    }
    return jsonResponse(body.data, route.cacheSeconds);
  } catch (error) {
    if (error instanceof NetworkError) return errorResponse(error);
    context.log(`unexpected ${error instanceof Error ? error.name : 'error'}`);
    return errorResponse(new NetworkError('upstream', 'Something went wrong. Try again later.'));
  }
}
