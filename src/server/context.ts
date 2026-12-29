// The API's shared state for this server process: the Transitland client (with the server-only
// key), its cache, the rate limits and the upstream budget; and the same for place search
// (Geoapify, its own key and budget). Built on first use and kept: the caches only help if
// requests share them.
// oxlint-disable-next-line import/no-unassigned-import -- Next's marker: a build error if a client component imports this
import 'server-only';

import type { ApiContext } from './api';
import { trustProxyFromEnv, type TrustProxy } from './client-address';
import { createGeoapifyClient } from './geoapify/client';
import { geoapifyKey } from './geoapify/key';
import { createPlacesService, type PlacesService } from './geoapify/service';
import { bodsAllowedFromEnv } from './transitland/bods';
import { RateLimiter } from './rate-limit';
import { createTransitlandClient } from './transitland/client';
import { createTransitlandService } from './transitland/service';
import { transitlandKey } from './transitland-key';
import { dailyBudgetFromEnv, UpstreamBudget, type BucketLimit } from './upstream-budget';

/** Requests one client may make, cached answers included: bursts of 60, then 1 a second. */
export const CLIENT_REQUEST_LIMIT: BucketLimit = { capacity: 60, refillPerSecond: 1 };

/**
 * Upstream calls one client may cause: bursts of 60, then one every 10 seconds. A big network's
 * route list alone can be 25 pages (Dan: o-sv8y-דן), and a dozen routes cost about 24 more, so a
 * client can open one big network after browsing another without waiting.
 */
export const CLIENT_UPSTREAM_LIMIT: BucketLimit = { capacity: 60, refillPerSecond: 1 / 10 };

/** Upstream calls from everyone together: bursts of 60, then 1 a second (Transitland's pace). */
export const GLOBAL_UPSTREAM_LIMIT: BucketLimit = { capacity: 60, refillPerSecond: 1 };

/**
 * Upstream calls per UTC day when TRANSITLAND_DAILY_BUDGET is not set. Transitland's Pay As You
 * Go plan (the one for commercial use) includes 10,000 REST queries a month, then bills per 1,000
 * (transit.land/llms.txt, 2026-12): 300 a day stays under it for a 31-day month, with room for
 * the odd manual test. The free Explorer plan is non-commercial and allows only 5,000.
 */
export const DEFAULT_DAILY_BUDGET = 300;

/** The part of the daily budget one client may use (120 of the default 300). */
export const CLIENT_DAILY_SHARE = 0.4;

/** Place searches from everyone together: 5 a second (the Geoapify free plan's rate). */
export const PLACES_GLOBAL_LIMIT: BucketLimit = { capacity: 5, refillPerSecond: 5 };

/**
 * Place searches per UTC day when GEOAPIFY_DAILY_BUDGET is not set: under the free plan's 3,000
 * credits a day (one per autocomplete request), with room for manual tests.
 */
export const DEFAULT_PLACES_DAILY_BUDGET = 2500;

/** What a refused place search says (the defaults talk about live transit data). */
export const PLACES_BUDGET_MESSAGES = {
  client:
    'You have searched for a lot of places in a short time. Try again in a few minutes, or move the map by hand.',
  global: 'Place search is busy right now. Try again in a moment.',
  daily:
    "Place search has reached today's limit on this server. Places found today still work; new searches are back after midnight UTC. You can still move the map by hand.",
} as const;

export interface ApiContextOptions {
  apiKey: string | null;
  /** The Geoapify key for place search (default: none, so /api/places answers 503). */
  geoapifyKey?: string | null;
  /** Used for both upstreams (tests answer by host). */
  fetch?: typeof fetch;
  now?: () => number;
  log?: (message: string) => void;
  /** Upstream calls per UTC day (default: TRANSITLAND_DAILY_BUDGET, else DEFAULT_DAILY_BUDGET). */
  dailyBudget?: number;
  /** Place searches per UTC day (default: GEOAPIFY_DAILY_BUDGET, else DEFAULT_PLACES_DAILY_BUDGET). */
  placesDailyBudget?: number;
  /** Which proxy headers to trust for client addresses (default: TRUST_PROXY). */
  trustProxy?: TrustProxy;
  /**
   * False skips the per-client limits: requests (CLIENT_REQUEST_LIMIT), upstream calls
   * (CLIENT_UPSTREAM_LIMIT) and the daily share, for both upstreams. Everyone's bucket and the
   * daily budget still apply. Default true; apiContext() passes false only on the development server.
   */
  clientLimits?: boolean;
  /**
   * Show UK Bus Open Data (BODS) networks and routes (default: TRANSITLAND_ALLOW_BODS=1). Hidden
   * until the app is registered with the Department for Transport (transitland/bods.ts).
   */
  allowBods?: boolean;
}

/**
 * True only on the development server (`pnpm dev`, which is `next dev`). Written as
 * `process.env.NODE_ENV` on purpose: `next build` replaces that exact expression with
 * "production" in the server bundle, so a production build (and `next start`, which e2e runs)
 * can never take the development path, whatever NODE_ENV says when it runs.
 */
export function isDevServer(): boolean {
  return process.env.NODE_ENV === 'development';
}

/** Logged once when the development server runs without per-client limits. */
export const DEV_LIMITS_NOTICE =
  'Development server: per-client rate limits are off. The daily budget still applies.';

/** The meters for one upstream: per-client ones only with `clientLimits`. */
function upstreamBudget(
  global: BucketLimit,
  daily: number,
  clientLimits: boolean,
  now: () => number,
  messages?: Readonly<Record<'client' | 'global' | 'daily', string>>,
): UpstreamBudget {
  return new UpstreamBudget({
    client: clientLimits ? CLIENT_UPSTREAM_LIMIT : null,
    global,
    daily,
    clientDaily: clientLimits ? Math.max(1, Math.floor(daily * CLIENT_DAILY_SHARE)) : null,
    ...(messages ? { messages } : {}),
    now,
  });
}

/** Place search, or null without a Geoapify key. */
function placesService(
  options: ApiContextOptions,
  clientLimits: boolean,
  now: () => number,
  log: (message: string) => void,
): PlacesService | null {
  const { geoapifyKey: key } = options;
  if (!key) return null;
  const daily =
    options.placesDailyBudget ??
    dailyBudgetFromEnv(process.env, DEFAULT_PLACES_DAILY_BUDGET, 'GEOAPIFY_DAILY_BUDGET');
  const client = createGeoapifyClient({
    apiKey: key,
    log,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const budget = upstreamBudget(
    PLACES_GLOBAL_LIMIT,
    daily,
    clientLimits,
    now,
    PLACES_BUDGET_MESSAGES,
  );
  return createPlacesService({ client, budget, now });
}

/** A fresh context. Without a key the live routes (or /api/places) answer 503 'unavailable'. */
export function createApiContext(options: ApiContextOptions): ApiContext {
  const { apiKey, now = Date.now, clientLimits = true } = options;
  const log = options.log ?? ((message: string) => console.warn(`[api] ${message}`));
  const trustProxy = options.trustProxy ?? trustProxyFromEnv(process.env);
  const limiter = clientLimits ? new RateLimiter({ ...CLIENT_REQUEST_LIMIT, now }) : null;
  const places = placesService(options, clientLimits, now, log);
  if (!apiKey) return { service: null, places, limiter, trustProxy, log };
  const daily = options.dailyBudget ?? dailyBudgetFromEnv(process.env, DEFAULT_DAILY_BUDGET);
  const budget = upstreamBudget(GLOBAL_UPSTREAM_LIMIT, daily, clientLimits, now);
  const client = createTransitlandClient({
    apiKey,
    log,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const allowBods = options.allowBods ?? bodsAllowedFromEnv(process.env);
  const service = createTransitlandService({ client, budget, allowBods, now, log });
  return { service, places, limiter, trustProxy, log };
}

let shared: ApiContext | undefined;

/** The context every route handler uses. */
export function apiContext(): ApiContext {
  if (!shared) {
    const dev = isDevServer();
    shared = createApiContext({
      apiKey: transitlandKey(),
      geoapifyKey: geoapifyKey(),
      clientLimits: !dev,
    });
    if (dev) shared.log(DEV_LIMITS_NOTICE);
    if (shared.trustProxy.kind === 'none' && process.env['NODE_ENV'] === 'production') {
      shared.log('TRUST_PROXY is not set: per-client rate limits are off. Set it behind a proxy.');
    }
  }
  return shared;
}
