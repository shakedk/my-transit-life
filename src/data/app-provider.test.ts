import { describe, expect, it, vi } from 'vitest';
import type { NetworkSummary, RouteSummary } from '@/domain/network';
import { createAppProvider, LIVE_OFF_NOTICE, UNREACHABLE_NOTICE } from './app-provider';
import { createLiveProvider } from './live-provider';
import { BVG_SAMPLE, diskSampleProvider, requestUrl } from './test-samples';

const BVG = 'o-u33d-berlinerverkehrsbetriebe';
const liveBvg: NetworkSummary = {
  id: BVG,
  name: 'Berliner Verkehrsbetriebe',
  shortName: 'BVG',
  place: 'Berlin, Germany',
  source: 'transitland',
  attribution: 'Via Transitland (transit.land/terms).',
};
const liveRoute: RouteSummary = {
  id: '174089541',
  onestopId: 'r-u33d8-100',
  networkId: BVG,
  shortName: '100',
  longName: '',
  mode: 'bus',
  color: null,
  textColor: null,
};

type Api = (path: string, url: URL) => Response | Promise<Response>;

/** The app provider over the real samples and a fake /api. */
function setup(api: Api) {
  const fetchMock = vi.fn<typeof fetch>((input) => {
    const url = new URL(requestUrl(input), 'http://app');
    return Promise.resolve(api(url.pathname, url));
  });
  const provider = createAppProvider(
    createLiveProvider({ fetch: fetchMock, sleep: () => Promise.resolve() }),
    diskSampleProvider(),
  );
  return { provider, fetchMock };
}

const noKey: Api = (path) =>
  path === '/api/status'
    ? Response.json({ live: false })
    : Response.json({ error: { code: 'unavailable', message: 'No key.' } }, { status: 503 });

const withKey: Api = (path) => {
  if (path === '/api/status') return Response.json({ live: true });
  if (path === '/api/networks') return Response.json({ networks: [liveBvg] });
  if (path === '/api/routes') return Response.json({ routes: [liveRoute] });
  return new Response('', { status: 404 });
};

describe('app provider: search', () => {
  it('falls back to the samples with a notice when the server has no key', async () => {
    const { provider, fetchMock } = setup(noKey);
    const result = await provider.searchNetworks('bvg');
    expect(result.networks.map((n) => n.id)).toEqual([BVG_SAMPLE]);
    expect(result.notice).toBe(LIVE_OFF_NOTICE);
    expect(await provider.liveStatus()).toBe('unavailable');
    // Only the status check went out; the search never reached /api/networks.
    expect(fetchMock.mock.calls.map(([input]) => requestUrl(input))).toEqual(['/api/status']);
  });

  it('lists live matches first, then sample ones', async () => {
    const { provider } = setup(withKey);
    const result = await provider.searchNetworks('BVG');
    expect(result.networks.map((n) => [n.id, n.source])).toEqual([
      [BVG, 'transitland'],
      [BVG_SAMPLE, 'sample'],
    ]);
    expect(result.notice).toBeNull();
    expect(await provider.listNetworks('BVG')).toEqual(result.networks);
  });

  it('lists the samples as featured networks for a short search', async () => {
    const { provider, fetchMock } = setup(withKey);
    const result = await provider.searchNetworks('');
    expect(result.networks.map((n) => n.id)).toEqual([BVG_SAMPLE]);
    expect(result.notice).toBeNull();
    expect(fetchMock.mock.calls.map(([input]) => requestUrl(input))).toEqual(['/api/status']);
  });

  it('shows the samples and says why when a live search fails', async () => {
    const { provider } = setup((path) =>
      path === '/api/status'
        ? Response.json({ live: true })
        : Response.json({ error: { code: 'timeout', message: 'Too slow.' } }, { status: 504 }),
    );
    const result = await provider.searchNetworks('berlin');
    expect(result.networks.map((n) => n.id)).toEqual([BVG_SAMPLE]);
    expect(result.notice).toBe('Too slow. Showing the sample networks only.');
  });

  it("shows the server's own reason when a live call is unavailable, and keeps trying live", async () => {
    let spent = true;
    const daily = "Live data has reached today's limit. The sample networks still work.";
    const { provider } = setup((path) => {
      if (path === '/api/status') return Response.json({ live: true });
      if (spent) {
        return Response.json({ error: { code: 'unavailable', message: daily } }, { status: 503 });
      }
      return Response.json({ networks: [liveBvg] });
    });
    expect(await provider.searchNetworks('bvg')).toMatchObject({ notice: daily });
    expect(await provider.liveStatus()).toBe('available');
    expect(provider.source).toBe('transitland');
    spent = false;
    const result = await provider.searchNetworks('bvg');
    expect(result.notice).toBeNull();
    expect(result.networks[0]?.id).toBe(BVG);
  });

  it('one failed status check does not turn live data off for the page', async () => {
    let up = false;
    const { provider } = setup((path) => {
      if (path === '/api/status') {
        return up
          ? Response.json({ live: true })
          : new Response('<html>oops</html>', { status: 500 });
      }
      return Response.json({ networks: [liveBvg] });
    });
    const first = await provider.searchNetworks('bvg');
    expect(first.notice).toBe(UNREACHABLE_NOTICE);
    expect(first.networks.map((n) => n.id)).toEqual([BVG_SAMPLE]);
    up = true;
    const second = await provider.searchNetworks('bvg');
    expect(second.notice).toBeNull();
    expect(second.networks.map((n) => n.id)).toEqual([BVG, BVG_SAMPLE]);
  });

  it('reports the samples as the source once the server says it has no key', async () => {
    const { provider } = setup(noKey);
    expect(provider.source).toBe('transitland');
    await provider.searchNetworks('bvg');
    expect(provider.source).toBe('sample');
  });

  it('passes an abort on instead of falling back', async () => {
    const controller = new AbortController();
    const { provider } = setup((path) => {
      if (path === '/api/status') return Response.json({ live: true });
      controller.abort();
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });
    await expect(
      provider.searchNetworks('bvg', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('app provider: routing by id', () => {
  it('sends sample networks and routes to the samples, others to the API', async () => {
    const { provider, fetchMock } = setup(withKey);
    expect(await provider.listRoutes(BVG_SAMPLE)).toHaveLength(24);
    expect((await provider.getNetwork(BVG_SAMPLE)).source).toBe('sample');
    expect((await provider.listStops('r-u33d-u1')).length).toBeGreaterThan(0);
    expect((await provider.getRouteGeometry('r-u33d-m10')).routeId).toBe('r-u33d-m10');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await provider.listRoutes(BVG)).toEqual([liveRoute]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports live errors as they are', async () => {
    const { provider } = setup(noKey);
    await expect(provider.listRoutes(BVG)).rejects.toMatchObject({ code: 'unavailable' });
    await expect(provider.listStops('174089541')).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('app provider: route cities', () => {
  it("adds a live Israeli route's city and end stops, and none to the samples", async () => {
    const dan = 'o-sv8y-דן';
    const danRoute: RouteSummary = {
      ...liveRoute,
      id: '123',
      networkId: dan,
      shortName: '1',
      longName: 'מסוף משה ארנס/רציפים-פתח תקוה<->ת.רק"ל הקוממיות/דרך בגין-בת ים-10',
    };
    const { provider } = setup((path) =>
      path === '/api/routes'
        ? Response.json({ routes: [danRoute] })
        : new Response('', { status: 404 }),
    );
    expect(await provider.listRoutes(dan)).toEqual([
      {
        ...danRoute,
        city: 'פתח תקוה → בת ים',
        endpoints: 'מסוף משה ארנס/רציפים ↔ ת.רק"ל הקוממיות/דרך בגין',
      },
    ]);
    const samples = await provider.listRoutes(BVG_SAMPLE);
    expect(samples).toHaveLength(24);
    expect(samples.some((r) => 'city' in r || 'endpoints' in r)).toBe(false);
  });
});
