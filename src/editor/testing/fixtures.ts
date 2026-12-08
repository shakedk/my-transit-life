// Small, hand-made network data for the editor's tests (unit, browser and screenshots). Not real
// data: three routes on a made-up grid near Berlin, sharing two stations.

import type { LonLat } from '@/domain/geo';
import type {
  NetworkProvider,
  NetworkSummary,
  RouteGeometry,
  RouteSummary,
  StopSummary,
} from '@/domain/network';
import { NetworkError } from '@/domain/network';
import {
  createPoster,
  PLAIN_BASEMAP,
  type Poster,
  type PosterRoute,
  type PosterStop,
} from '@/domain/poster';

export const SAMPLE_NETWORK: NetworkSummary = {
  id: 'o-u33d-testtransit',
  name: 'Test Transit',
  shortName: 'TT',
  place: 'Testville',
  source: 'sample',
  attribution: 'Made-up data for tests.',
};

export const LIVE_NETWORK: NetworkSummary = {
  id: 'o-9q9-livelines',
  name: 'Live Lines',
  shortName: null,
  place: 'Elsewhere',
  source: 'transitland',
  attribution: null,
};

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

function fixtureRouteById(id: string): FixtureRoute {
  const found = FIXTURE_ROUTES.find((r) => r.summary.id === id);
  if (!found) throw new NetworkError('not-found', 'No such route.');
  return found;
}

/** A provider over the fixtures, with an optional delay so loading states show. */
export function fixtureProvider(options: { delayMs?: number } = {}): NetworkProvider {
  const wait = (signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, options.delayMs ?? 0);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
  return {
    source: 'sample',
    listNetworks: async (search, opts) => {
      await wait(opts?.signal);
      const all = [SAMPLE_NETWORK, LIVE_NETWORK];
      const query = search.trim().toLowerCase();
      return query ? all.filter((n) => n.name.toLowerCase().includes(query)) : [SAMPLE_NETWORK];
    },
    listRoutes: async (networkId, opts) => {
      await wait(opts?.signal);
      return networkId === SAMPLE_NETWORK.id ? FIXTURE_ROUTES.map((r) => r.summary) : [];
    },
    getRouteGeometry: async (routeId, opts) => {
      await wait(opts?.signal);
      return fixtureRouteById(routeId).geometry;
    },
    listStops: async (routeId, opts) => {
      await wait(opts?.signal);
      return fixtureRouteById(routeId).stops;
    },
  };
}

/** A poster route from a fixture route. */
export function fixturePosterRoute(index: number, color = '#0072ce'): PosterRoute {
  const route = FIXTURE_ROUTES[index];
  if (!route) throw new Error(`No fixture route ${index}`);
  return {
    id: route.summary.id,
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
    label: { text: stop.name, visible: true, offset: [12, 0], anchor: 'start' },
  }));
}

/** A blank test poster (plain background, fixed id and time). */
export function testPoster(id = 'test-poster'): Poster {
  return createPoster({ id, now: new Date('2026-12-08T12:00:00Z'), basemap: PLAIN_BASEMAP });
}
