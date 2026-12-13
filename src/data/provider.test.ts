import { describe, expect, it } from 'vitest';
import { createAppProvider } from './app-provider';
import { createLiveProvider } from './live-provider';
import { loadPosterRoute } from './provider';
import { BVG_SAMPLE, diskSampleProvider } from './test-samples';
import { offLineStopIds, toPosterRoute, toPosterStops } from './to-poster';

/** Our /api on a server without a key. */
function noKey(): Promise<Response> {
  return Promise.resolve(
    Response.json({ error: { code: 'unavailable', message: 'No key.' } }, { status: 503 }),
  );
}

/** The app provider over the real samples, on a server without a key. */
function provider() {
  return createAppProvider(
    createLiveProvider({ fetch: noKey, sleep: () => Promise.resolve() }),
    diskSampleProvider(),
  );
}

describe('loadPosterRoute', () => {
  it('converts a route, its stops, and says which stops are off the drawn line', async () => {
    const app = provider();
    const route = (await app.listRoutes(BVG_SAMPLE)).find((r) => r.shortName === 'M1');
    if (!route) throw new Error('No sample route M1');
    const loaded = await loadPosterRoute(route, '#123456', { provider: app });

    const [geometry, stops] = await Promise.all([
      app.getRouteGeometry(route.id),
      app.listStops(route.id),
    ]);
    const posterRoute = toPosterRoute(route, geometry, '#123456');
    expect(loaded.route).toEqual(posterRoute);
    expect(loaded.stops).toEqual(toPosterStops(stops, route.id));
    expect(loaded.offLineStopIds).toEqual(offLineStopIds(posterRoute, stops));
    expect(loaded.offLineStopIds.length).toBeGreaterThan(0);
    const ids = new Set(loaded.stops.map((s) => s.id));
    expect(loaded.offLineStopIds.every((id) => ids.has(id))).toBe(true);
  });

  it('marks no stop of a U-Bahn line', async () => {
    const app = provider();
    const route = (await app.listRoutes(BVG_SAMPLE)).find((r) => r.shortName === 'U2');
    if (!route) throw new Error('No sample route U2');
    expect((await loadPosterRoute(route, '#123456', { provider: app })).offLineStopIds).toEqual([]);
  });
});
