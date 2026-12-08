// The API's shared state for this server process: the Transitland client (with the server-only
// key), its cache, and the rate limits. Built on first use and kept: the cache only helps if
// requests share it.
// oxlint-disable-next-line import/no-unassigned-import -- Next's marker: a build error if a client component imports this
import 'server-only';

import type { ApiContext } from './api';
import { RateLimiter } from './rate-limit';
import { createTransitlandClient } from './transitland/client';
import { createTransitlandService } from './transitland/service';
import { transitlandKey } from './transitland-key';

/** Requests one client may make: bursts of 60, then 1 a second (route lists, stops, searches). */
export const CLIENT_LIMIT = { capacity: 60, refillPerSecond: 1 } as const;
/** Calls to Transitland from everyone together: bursts of 60, then 1 a second (60 a minute). */
export const UPSTREAM_LIMIT = { capacity: 60, refillPerSecond: 1 } as const;

export interface ApiContextOptions {
  apiKey: string | null;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (message: string) => void;
}

/** A fresh context. Without a key the live routes answer 503 'unavailable'. */
export function createApiContext(options: ApiContextOptions): ApiContext {
  const { apiKey, now = Date.now } = options;
  const log = options.log ?? ((message: string) => console.warn(`[api] ${message}`));
  const limiter = new RateLimiter({ ...CLIENT_LIMIT, now });
  if (!apiKey) return { service: null, limiter, log };
  const client = createTransitlandClient({
    apiKey,
    log,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const service = createTransitlandService({
    client,
    upstreamLimiter: new RateLimiter({ ...UPSTREAM_LIMIT, now }),
    now,
    log,
  });
  return { service, limiter, log };
}

let shared: ApiContext | undefined;

/** The context every route handler uses. */
export function apiContext(): ApiContext {
  shared ??= createApiContext({ apiKey: transitlandKey() });
  return shared;
}
