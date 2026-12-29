// Small, hand-made network data for the editor's tests (unit, browser and screenshots). Not real
// data: three routes on a made-up grid near Berlin, sharing two stations.
//
// fixtureProvider() runs the data layer's real provider (src/data: createAppProvider over the
// sample and live providers) on this data: the "sample" network is served like a bundled sample
// file, and the "live" network by a fake /api, so the editor sees exactly what the app would.

import { createAppProvider, type AppNetworkProvider } from '@/data/app-provider';
import { createLiveProvider } from '@/data/live-provider';
import { createSampleProvider } from '@/data/sample-provider';
import type { LonLat } from '@/domain/geo';
import type { NetworkSummary, RouteGeometry, RouteSummary, StopSummary } from '@/domain/network';
import {
  createPoster,
  PLAIN_BASEMAP,
  type Poster,
  type PosterRoute,
  type PosterStop,
} from '@/domain/poster';

export const SAMPLE_NETWORK: NetworkSummary = {
  // Sample ids end in `~sample` (src/data/sample-provider.ts): that is how calls are routed.
  id: 'o-u33d-testtransit~sample',
  name: 'Test Transit',
  shortName: 'TT',
  place: 'Testville',
  source: 'sample',
  attribution: 'Made-up data for tests.',
};

/** A live network, as one network (useNetwork) answers it: with its full license credit. */
export const LIVE_NETWORK: NetworkSummary = {
  id: 'o-9q9-livelines',
  name: 'Live Lines',
  shortName: null,
  place: 'Elsewhere',
  source: 'transitland',
  attribution: 'Data: Live Lines open data, CC-BY-4.0. Via Transitland (transit.land/terms).',
};

/** The generic credit live search results carry (the poster must use LIVE_NETWORK's). */
export const LIVE_SEARCH_CREDIT = 'Via Transitland (transit.land/terms).';

const line = (from: LonLat, to: LonLat, steps: number): LonLat[] =>
  Array.from({ length: steps + 1 }, (_, i) => [
    from[0] + ((to[0] - from[0]) * i) / steps,
    from[1] + ((to[1] - from[1]) * i) / steps,
  ]);

interface FixtureRoute {
  summary: RouteSummary;
  geometry: RouteGeometry;
  stops: StopSummary[];
}

function fixtureRoute(
  id: string,
  shortName: string,
  mode: RouteSummary['mode'],
  color: string | null,
  from: LonLat,
  to: LonLat,
  stopNames: string[],
): FixtureRoute {
  const points = line(from, to, stopNames.length - 1);
  return {
    summary: {
      id,
      onestopId: null,
      networkId: SAMPLE_NETWORK.id,
      shortName,
      longName: `${stopNames[0]} – ${stopNames.at(-1)}`,
      mode,
      color,
      textColor: null,
    },
    geometry: { routeId: id, geometry: { type: 'MultiLineString', coordinates: [points] } },
    // Listed out of order on purpose: providers sort, but the editor must not rely on it.
    stops: stopNames
      .map((name, i) => ({
        id: `${id}-s${i}`,
        onestopId: null,
        name,
        station: null,
        position: points[i] ?? from,
      }))
      .toReversed(),
  };
}

/** East–west, north–south and diagonal lines; "Central" and "Harbour" are interchanges. */
export const FIXTURE_ROUTES: readonly FixtureRoute[] = [
  fixtureRoute(
    'r1',
    'U1',
    'subway',
    '#e4002b',
    [13.3, 52.5],
    [13.5, 52.5],
    ['West End', 'Market', 'Central', 'Harbour', 'East Gate'],
  ),
  fixtureRoute(
    'r2',
    'U2',
    'subway',
    null,
    [13.4, 52.6],
    [13.4, 52.4],
    ['North Park', 'Museum', 'Central', 'Old Town', 'South Yard'],
  ),
  fixtureRoute(
    'r3',
    'M10',
    'tram',
    '#f2a900',
    [13.45, 52.45],
    [13.45, 52.55],
    ['Riverside', 'Harbour', 'Mill Lane'],
  ),
  fixtureRoute('r4', '100', 'bus', null, [13.32, 52.48], [13.38, 52.53], ['Zoo', 'Tower']),
];

// Make the shared stations sit exactly where both lines cross.
const central: LonLat = [13.4, 52.5];
const harbour: LonLat = [13.45, 52.5];
for (const route of FIXTURE_ROUTES) {
  for (const stop of route.stops) {
    if (stop.name === 'Central') stop.position = central;
    if (stop.name === 'Harbour') stop.position = harbour;
  }
}

export interface FixtureProviderOptions {
  /** Delay before every answer, so loading states show. */
  delayMs?: number;
  /** Whether the fake server has a Transitland key (default true). */
  live?: boolean;
}

/** Resolves after `ms`, or rejects with an AbortError when `signal` aborts first. */
function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal?.aborted) {
      abort();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      abort();
    });
  });
}

/** The fixture's sample files, as public/samples/ would serve them. */
function sampleFile(file: string): unknown {
  if (file === 'index.json') {
    return {
      format: 'transit-life-samples',
      version: 1,
      networks: [{ network: SAMPLE_NETWORK, files: ['test-transit.json'] }],
    };
  }
  if (file === 'test-transit.json') {
    return {
      format: 'transit-life-sample',
      version: 1,
      networkId: SAMPLE_NETWORK.id,
      title: SAMPLE_NETWORK.name,
      routes: FIXTURE_ROUTES.map((r) => ({
        route: r.summary,
        geometry: r.geometry.geometry,
        stops: r.stops,
      })),
    };
  }
  throw new Error(`No sample file ${file}`);
}

const apiError = (code: string, message: string, status: number): Response =>
  Response.json({ error: { code, message } }, { status });

/** Our /api as the server answers it, for the one live network (no routes). */
function fakeApi(url: URL, live: boolean): Response {
  if (url.pathname === '/api/status') return Response.json({ live });
  if (!live) return apiError('unavailable', 'No key.', 503);
  if (url.pathname === '/api/networks') {
    const search = (url.searchParams.get('search') ?? '').toLowerCase();
    const found = LIVE_NETWORK.name.toLowerCase().includes(search);
    return Response.json({
      networks: found ? [{ ...LIVE_NETWORK, attribution: LIVE_SEARCH_CREDIT }] : [],
    });
  }
  if (url.pathname === '/api/network' && url.searchParams.get('id') === LIVE_NETWORK.id) {
    return Response.json({ network: LIVE_NETWORK });
  }
  if (url.pathname === '/api/routes' && url.searchParams.get('network') === LIVE_NETWORK.id) {
    return Response.json({ routes: [] });
  }
  return apiError('not-found', 'Not found.', 404);
}

/** The app's provider over the fixtures (see the top of this file). */
export function fixtureProvider(options: FixtureProviderOptions = {}): AppNetworkProvider {
  const delayMs = options.delayMs ?? 0;
  const live = options.live ?? true;
  const fetchFake: typeof fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    await wait(delayMs, init?.signal);
    return fakeApi(new URL(href, 'http://localhost'), live);
  };
  return createAppProvider(
    createLiveProvider({ fetch: fetchFake }),
    createSampleProvider(async (file) => {
      await wait(delayMs);
      return sampleFile(file);
    }),
  );
}

/** A poster route from a fixture route. */
export function fixturePosterRoute(index: number, color = '#0072ce'): PosterRoute {
  const route = FIXTURE_ROUTES[index];
  if (!route) throw new Error(`No fixture route ${index}`);
  return {
    id: route.summary.id,
    networkId: route.summary.networkId,
    onestopId: null,
    shortName: route.summary.shortName,
    name: route.summary.longName,
    mode: route.summary.mode,
    color: route.summary.color ?? color,
    geometry: route.geometry.geometry,
  };
}

/** Poster stops from a fixture route (in the provider's order, which is reversed). */
export function fixturePosterStops(index: number): PosterStop[] {
  const route = FIXTURE_ROUTES[index];
  if (!route) throw new Error(`No fixture route ${index}`);
  return route.stops.map((stop) => ({
    id: stop.id,
    name: stop.name,
    position: stop.position,
    routeIds: [route.summary.id],
    dot: null,
    label: { text: stop.name, visible: true, offset: [0, 0], anchor: 'start' },
  }));
}

/** A blank test poster (plain background, fixed id and time). */
export function testPoster(id = 'test-poster'): Poster {
  return createPoster({ id, now: new Date('2026-12-08T12:00:00Z'), basemap: PLAIN_BASEMAP });
}
