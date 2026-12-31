import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsBatch } from '@/analytics/events';
import { handleEvents, posthogBatch, type AnalyticsContext } from './analytics';
import { RateLimiter } from './rate-limit';

const VISIT = '6f1c2a40-1b2c-4d5e-8f90-123456789abc';
const BATCH: AnalyticsBatch = {
  visit: VISIT,
  events: [
    { event: { name: 'look_applied', props: { look: 'night' } }, at: '2027-01-01T10:00:00.000Z' },
  ],
};

function context(overrides: Partial<AnalyticsContext> = {}) {
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}')));
  const logs: string[] = [];
  const ctx: AnalyticsContext = {
    projectKey: 'phc_test',
    host: 'https://eu.i.posthog.com',
    limiter: new RateLimiter({ capacity: 10, refillPerSecond: 0.001 }),
    trustProxy: { kind: 'none' },
    fetch: fetchMock,
    log: (m) => logs.push(m),
    ...overrides,
  };
  return { ctx, fetchMock, logs };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://localhost/api/events', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7', ...headers },
  });

describe('/api/events', () => {
  it('forwards a checked batch to PostHog, anonymous and without the visitor IP', async () => {
    const { ctx, fetchMock } = context();
    const response = await handleEvents(post(BATCH), ctx);
    expect(response.status).toBe(204);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://eu.i.posthog.com/batch/');
    const sent = typeof init?.body === 'string' ? init.body : '';
    expect(JSON.parse(sent)).toEqual(posthogBatch('phc_test', BATCH));
    expect(sent).not.toContain('203.0.113.7');
    expect(JSON.parse(sent).batch[0].properties).toMatchObject({
      look: 'night',
      distinct_id: VISIT,
      $process_person_profile: false,
      $geoip_disable: true,
    });
  });

  it('does not exist without a project key', async () => {
    const { ctx, fetchMock } = context({ projectKey: null });
    expect((await handleEvents(post(BATCH), ctx)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses other sites, bad batches, big bodies and floods', async () => {
    const { ctx, fetchMock } = context();
    expect((await handleEvents(post(BATCH, { 'sec-fetch-site': 'cross-site' }), ctx)).status).toBe(
      403,
    );
    expect((await handleEvents(post({ visit: VISIT, events: [] }), ctx)).status).toBe(400);
    expect((await handleEvents(post('{broken'), ctx)).status).toBe(400);
    expect((await handleEvents(post('x'.repeat(20_000)), ctx)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    const tight = context({
      limiter: new RateLimiter({ capacity: 1, refillPerSecond: 0.001 }),
    }).ctx;
    expect((await handleEvents(post(BATCH), tight)).status).toBe(204);
    expect((await handleEvents(post(BATCH), tight)).status).toBe(429);
  });

  it('answers 204 even when PostHog is down', async () => {
    const { ctx, logs } = context({ fetch: () => Promise.reject(new TypeError('offline')) });
    expect((await handleEvents(post(BATCH), ctx)).status).toBe(204);
    expect(logs).toEqual(['posthog unreachable: TypeError']);
  });
});
