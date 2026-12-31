// A tiny poster for the map and poster tests: two routes that share a street in Berlin (so
// braid draws them side by side), three stops (one interchange), the plain background.

import {
  createPoster,
  PLAIN_BASEMAP,
  type Poster,
  type PosterNetwork,
  type PosterRoute,
  type PosterStop,
} from '@/domain/poster';

const shared: [number, number][] = [
  [13.38, 52.52],
  [13.39, 52.52],
  [13.4, 52.52],
];

/** The tiny poster's network. */
export const TINY_NETWORK: PosterNetwork = {
  source: 'sample',
  id: 'o-u33d-berlinerverkehrsbetriebe',
  name: 'BVG',
  attribution: 'Data: test feed',
};

export const TINY_ROUTES: PosterRoute[] = [
  {
    id: 'r-a',
    networkId: TINY_NETWORK.id,
    onestopId: null,
    shortName: 'A1',
    name: '',
    mode: 'tram',
    color: '#d7263d',
    // Two parts: the longer one (west to east, then north) is the one drawn.
    geometry: {
      type: 'MultiLineString',
      coordinates: [
        [...shared, [13.41, 52.53]],
        [
          [13.39, 52.52],
          [13.395, 52.52],
        ],
      ],
    },
  },
  {
    id: 'r-b',
    networkId: TINY_NETWORK.id,
    onestopId: null,
    shortName: 'B2',
    name: 'Bee line',
    mode: 'tram',
    color: '#1b998b',
    geometry: { type: 'MultiLineString', coordinates: [[...shared, [13.41, 52.51]]] },
  },
];

function stop(
  id: string,
  position: [number, number],
  routeIds: string[],
  text: string,
): PosterStop {
  return {
    id,
    name: text,
    position,
    routeIds,
    dot: null,
    label: { text, visible: true, offset: [0, 0], anchor: 'start' },
  };
}

export const TINY_STOPS: PosterStop[] = [
  stop('s-west', [13.38, 52.5201], ['r-a', 'r-b'], 'West'),
  stop('s-mid', [13.39, 52.5199], ['r-a', 'r-b'], 'Middle'),
  stop('s-north', [13.41, 52.53], ['r-a'], 'North End'),
];

/** The tiny poster: A3 portrait, classic, plain background, view on the routes. */
export function tinyPoster(overrides: Partial<Poster> = {}): Poster {
  const base = createPoster({
    id: 'tiny',
    now: new Date('2026-12-08T00:00:00Z'),
    basemap: PLAIN_BASEMAP,
  });
  return {
    ...base,
    networks: [TINY_NETWORK],
    routes: TINY_ROUTES,
    stops: TINY_STOPS,
    text: { title: 'Tiny lines', subtitle: 'Two routes, one street' },
    view: { center: [13.395, 52.52], zoom: 13, bearing: 0 },
    ...overrides,
  };
}
