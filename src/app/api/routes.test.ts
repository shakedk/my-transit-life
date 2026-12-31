// The route files only wire src/server/handlers to the shared context; this checks the wiring
// with no Transitland or Geoapify key (as in CI). src/server/handlers.test.ts covers the behaviour.
import { describe, expect, it, vi } from 'vitest';
import { apiErrorSchema } from '@/domain/network';
import * as area from './area/route';
import * as places from './places/route';
import * as network from './network/route';
import * as networks from './networks/route';
import * as routeGeometry from './route-geometry/route';
import * as routes from './routes/route';
import * as status from './status/route';
import * as stops from './stops/route';

vi.mock('server-only', () => ({}));
vi.stubEnv('TRANSITLAND_API_KEY', '');
vi.stubEnv('GEOAPIFY_API_KEY', '');

const get = (path: string) => new Request(`http://localhost${path}`);

describe('/api route files', () => {
  it('are never prerendered', () => {
    for (const route of [status, networks, network, routes, routeGeometry, stops, area, places]) {
      expect(route.dynamic).toBe('force-dynamic');
    }
  });

  it('report live data as off without a key, and limits on (not the dev server)', async () => {
    expect(await status.GET().json()).toEqual({ live: false, clientLimits: true });
  });

  it.each([
    [networks.GET, '/api/networks?search=bvg'],
    [network.GET, '/api/network?id=o-u33d-berlinerverkehrsbetriebe'],
    [routes.GET, '/api/routes?network=o-u33d-berlinerverkehrsbetriebe'],
    [routeGeometry.GET, '/api/route-geometry?route=1'],
    [stops.GET, '/api/stops?route=1'],
    [area.GET, '/api/area?bbox=13.35,52.49,13.45,52.54'],
    [places.GET, '/api/places?text=berlin'],
  ])('answer 503 unavailable (%#)', async (handler, path) => {
    const response = await handler(get(path));
    expect(response.status).toBe(503);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe('unavailable');
  });

  it('check input first', async () => {
    expect((await stops.GET(get('/api/stops?route=x'))).status).toBe(400);
  });
});
