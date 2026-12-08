import { describe, expect, it, vi } from 'vitest';
import { NetworkError, type NetworkSummary, type RouteSummary } from '@/domain/network';
import { createLiveProvider } from './live-provider';
import { requestUrl } from './test-samples';

const BVG = 'o-u33d-berlinerverkehrsbetriebe';

const network: NetworkSummary = {
  id: BVG,
  name: 'Berliner Verkehrsbetriebe',
  shortName: 'BVG',
  place: 'Berlin, Germany',
  source: 'transitland',
  attribution: 'Data source: DELFI e.V. Via Transitland (transit.land).',
};
const route: RouteSummary = {
  id: '174089541',
  onestopId: 'r-u33d8-100',
  networkId: BVG,
  shortName: '100',
  longName: '',
  mode: 'bus',
  color: null,
  textColor: null,
};
const geometry = {
  routeId: '174089541',
  geometry: {
    type: 'MultiLineString',
    coordinates: [
      [
        [13.33, 52.5],
        [13.41, 52.52],
      ],
    ],
  },
};

/** A live provider over a fake /api that answers by path. */
function setup(answer: (url: URL) => Response | Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>((input) => {
    const url = new URL(requestUrl(input), 'http://app');
    return Promise.resolve(answer(url));
  });
  return { provider: createLiveProvider({ fetch: fetchMock }), fetchMock };
}

async function failure(promise: Promise<unknown>): Promise<NetworkError> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof NetworkError))
    throw new Error(`Expected a NetworkError: ${String(error)}`);
  return error;
}

describe('live provider: input checks before any request', () => {
  it('refuses bad ids and too-long searches, and skips too-short ones', async () => {
    const { provider, fetchMock } = setup(() => Response.json({}));
    expect((await failure(provider.listRoutes('bvg'))).code).toBe('invalid-input');
    expect((await failure(provider.getNetwork('r-u33d-m8'))).code).toBe('invalid-input');
    expect((await failure(provider.getRouteGeometry('r-u33d-m8'))).code).toBe('invalid-input');
    expect((await failure(provider.listStops('12a'))).code).toBe('invalid-input');
    expect((await failure(provider.listNetworks('x'.repeat(65)))).code).toBe('invalid-input');
    expect(await provider.listNetworks(' b ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('live provider: answers', () => {
  it('calls our API with encoded query params and checks the answers', async () => {
    const { provider, fetchMock } = setup((url) => {
      switch (url.pathname) {
        case '/api/networks':
          return Response.json({ networks: [network] });
        case '/api/network':
          return Response.json({ network });
        case '/api/routes':
          return Response.json({ routes: [route] });
        case '/api/route-geometry':
          return Response.json(geometry);
        case '/api/stops':
          return Response.json({ stops: [] });
        default:
          return new Response('not found', { status: 404 });
      }
    });
    expect(await provider.listNetworks('Berlin U')).toEqual([network]);
    expect(await provider.getNetwork(BVG)).toEqual(network);
    expect(await provider.listRoutes(BVG)).toEqual([route]);
    expect((await provider.getRouteGeometry('174089541')).routeId).toBe('174089541');
    expect(await provider.listStops('174089541')).toEqual([]);
    const urls = fetchMock.mock.calls.map(([input]) => requestUrl(input));
    expect(urls).toEqual([
      '/api/networks?search=Berlin+U',
      `/api/network?id=${BVG}`,
      `/api/routes?network=${BVG}`,
      '/api/route-geometry?route=174089541',
      '/api/stops?route=174089541',
    ]);
  });

  it('keeps finished answers, so asking again makes no request', async () => {
    const { provider, fetchMock } = setup(() => Response.json({ routes: [route] }));
    await provider.listRoutes(BVG);
    await provider.listRoutes(BVG);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses answers that break the contract, or are for another route', async () => {
    const wrong = setup(() => Response.json({ routes: [{ id: 'x y' }] }));
    expect((await failure(wrong.provider.listRoutes(BVG))).code).toBe('upstream');
    const other = setup(() => Response.json({ ...geometry, routeId: '1' }));
    expect((await failure(other.provider.getRouteGeometry('174089541'))).code).toBe('upstream');
  });
});

describe('live provider: failures', () => {
  it("passes on the server's error code and message", async () => {
    const { provider } = setup(() =>
      Response.json(
        { error: { code: 'unavailable', message: 'No key on this server.' } },
        { status: 503 },
      ),
    );
    const error = await failure(provider.listRoutes(BVG));
    expect([error.code, error.message]).toEqual(['unavailable', 'No key on this server.']);
  });

  it('maps an error page without our body by its status', async () => {
    const statuses = [
      [400, 'invalid-input'],
      [404, 'not-found'],
      [429, 'rate-limited'],
      [503, 'unavailable'],
      [504, 'timeout'],
      [500, 'upstream'],
    ] as const;
    const codes = await Promise.all(
      statuses.map(async ([status]) => {
        const { provider } = setup(() => new Response('<html>oops</html>', { status }));
        return (await failure(provider.listStops('1'))).code;
      }),
    );
    expect(codes).toEqual(statuses.map(([, code]) => code));
  });

  it('reports an unreachable server', async () => {
    const { provider } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    const error = await failure(provider.listStops('1'));
    expect(error.code).toBe('upstream');
    expect(error.message).toMatch(/could not reach/iu);
  });

  it('passes an abort on as an AbortError', async () => {
    const controller = new AbortController();
    const { provider } = setup(() => {
      controller.abort();
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });
    await expect(provider.listStops('1', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('live provider: isAvailable', () => {
  it('is true when the server has a key, asked once', async () => {
    const { provider, fetchMock } = setup(() => Response.json({ live: true }));
    expect(await provider.isAvailable()).toBe(true);
    expect(await provider.isAvailable()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('is false without a key, without an API (a 404 page) or offline', async () => {
    const off = setup(() => Response.json({ live: false }));
    const missing = setup(() => new Response('<html></html>', { status: 404 }));
    const offline = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(
      await Promise.all([
        off.provider.isAvailable(),
        missing.provider.isAvailable(),
        offline.provider.isAvailable(),
      ]),
    ).toEqual([false, false, false]);
  });

  it('asks again after an aborted check', async () => {
    const controller = new AbortController();
    let calls = 0;
    const { provider } = setup(() => {
      calls += 1;
      if (calls === 1) {
        controller.abort();
        return Promise.reject(new DOMException('aborted', 'AbortError'));
      }
      return Response.json({ live: true });
    });
    expect(await provider.isAvailable({ signal: controller.signal })).toBe(false);
    expect(await provider.isAvailable()).toBe(true);
  });
});
