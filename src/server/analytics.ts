// POST /api/events: the browser's analytics batches (docs/v2/ANALYTICS.md), checked against the
// event catalog (src/analytics/events.ts) and forwarded to PostHog (EU) from this server. So
// PostHog never sees the visitor's IP address or browser, only our server; geo lookup is off and
// no person profiles are made. Without POSTHOG_PROJECT_KEY the route answers 404 (the layout
// does not turn analytics on then, so nothing calls it).

import { analyticsBatchSchema, type AnalyticsBatch } from '@/analytics/events';
import { errorResponse, isCrossSite, RESOURCE_POLICY } from './api';
import { clientKey, SHARED_CLIENT, trustProxyFromEnv, type TrustProxy } from './client-address';
import { NetworkError } from '@/domain/network';
import { RateLimiter } from './rate-limit';

export const DEFAULT_POSTHOG_HOST = 'https://eu.i.posthog.com';
/** Most bytes of one batch. */
const MAX_BYTES = 16 * 1024;
const noStore = { 'cache-control': 'no-store', ...RESOURCE_POLICY } as const;

export interface AnalyticsContext {
  /** Null: analytics is off. */
  projectKey: string | null;
  host: string;
  limiter: RateLimiter;
  trustProxy: TrustProxy;
  fetch: typeof fetch;
  log: (message: string) => void;
}

/** PostHog's batch body for our events: anonymous (no person profile), no geo lookup. */
export function posthogBatch(projectKey: string, batch: AnalyticsBatch) {
  return {
    api_key: projectKey,
    batch: batch.events.map(({ event, at }) => ({
      event: event.name,
      timestamp: at,
      properties: {
        ...event.props,
        distinct_id: batch.visit,
        $process_person_profile: false,
        $geoip_disable: true,
        $lib: 'transit-life-server',
      },
    })),
  };
}

export async function handleEvents(request: Request, context: AnalyticsContext): Promise<Response> {
  if (!context.projectKey) return new Response('Not found', { status: 404, headers: noStore });
  if (isCrossSite(request)) {
    return errorResponse(
      new NetworkError('invalid-input', 'Only this site can use this API.'),
      undefined,
      403,
    );
  }
  const key = clientKey(request, context.trustProxy);
  const limit = context.limiter.take(key === SHARED_CLIENT ? 'shared' : key);
  if (!limit.ok) {
    return errorResponse(
      new NetworkError('rate-limited', 'Too many requests.'),
      limit.retryAfterSeconds,
    );
  }
  if (Number(request.headers.get('content-length')) > MAX_BYTES) {
    return errorResponse(new NetworkError('invalid-input', 'The request is too large.'));
  }
  const text = await request.text().catch(() => '');
  if (text.length > MAX_BYTES) {
    return errorResponse(new NetworkError('invalid-input', 'The request is too large.'));
  }
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const batch = analyticsBatchSchema.safeParse(body);
  if (!batch.success)
    return errorResponse(new NetworkError('invalid-input', 'Not an event batch.'));
  try {
    const response = await context.fetch(`${context.host}/batch/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(posthogBatch(context.projectKey, batch.data)),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) context.log(`posthog answered ${response.status}`);
  } catch (error) {
    context.log(`posthog unreachable: ${error instanceof Error ? error.name : 'error'}`);
  }
  // The browser does nothing with the answer: never make it retry.
  return new Response(null, { status: 204, headers: noStore });
}

let shared: AnalyticsContext | undefined;

/** Built once per server process from the environment. */
export function analyticsContext(): AnalyticsContext {
  shared ??= {
    projectKey: process.env['POSTHOG_PROJECT_KEY']?.trim() || null,
    host: process.env['POSTHOG_HOST']?.trim() || DEFAULT_POSTHOG_HOST,
    // A burst of 20 batches, then one every 3 s per client: far above a real visit.
    limiter: new RateLimiter({ capacity: 20, refillPerSecond: 1 / 3 }),
    trustProxy: trustProxyFromEnv(process.env),
    fetch: (input, init) => fetch(input, init),
    log: (message) => console.warn(`[analytics] ${message}`),
  };
  return shared;
}

/** True when this server forwards analytics (the layout turns the browser side on). */
export const analyticsEnabled = (): boolean => Boolean(process.env['POSTHOG_PROJECT_KEY']?.trim());
