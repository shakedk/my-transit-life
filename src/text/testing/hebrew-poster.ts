// A small Hebrew poster for the right-to-left tests: two Dan-like routes that share a street in
// Tel Aviv–Yafo, five stops named the way the live Dan feed names them (Hebrew mixed with
// digits, Latin, quotes, slashes and brackets), the plain background. Not a shared fixture.

import {
  createPoster,
  PLAIN_BASEMAP,
  type Poster,
  type PosterRoute,
  type PosterNetwork,
  type PosterStop,
} from '@/domain/poster';

const shared: [number, number][] = [
  [34.765, 32.05],
  [34.77, 32.056],
  [34.776, 32.062],
];

const DAN: PosterNetwork = {
  source: 'transitland',
  id: 'o-sv8y-דן',
  name: 'דן',
  attribution: 'Data: test feed',
};

const ROUTES: PosterRoute[] = [
  {
    id: 'r-10',
    networkId: DAN.id,
    onestopId: null,
    shortName: '10',
    name: 'בת ים - תל אביב',
    mode: 'bus',
    color: '#1f6fb2',
    geometry: {
      type: 'MultiLineString',
      coordinates: [[...shared, [34.782, 32.07], [34.79, 32.076]]],
    },
  },
  {
    id: 'r-89',
    networkId: DAN.id,
    onestopId: null,
    shortName: '89',
    name: 'קו לילה',
    mode: 'bus',
    color: '#e0582a',
    geometry: { type: 'MultiLineString', coordinates: [[...shared, [34.784, 32.06]]] },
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

/** The stops' names, in logical order (as typed and stored). */
export const HEBREW_STOP_NAMES = {
  start: '10-בת ים',
  junction: 'ת.רק"ל הקוממיות/דרך בגין',
  station: 'תחנה מרכזית (קומה 6)',
  azrieli: 'עזריאלי Azrieli',
  shalom: 'שלום',
} as const;

const STOPS: PosterStop[] = [
  stop('s-start', [34.765, 32.05], ['r-10', 'r-89'], HEBREW_STOP_NAMES.start),
  stop('s-junction', [34.77, 32.056], ['r-10', 'r-89'], HEBREW_STOP_NAMES.junction),
  stop('s-station', [34.776, 32.062], ['r-10', 'r-89'], HEBREW_STOP_NAMES.station),
  stop('s-azrieli', [34.79, 32.076], ['r-10'], HEBREW_STOP_NAMES.azrieli),
  stop('s-shalom', [34.784, 32.06], ['r-89'], HEBREW_STOP_NAMES.shalom),
];

/** The Hebrew poster: A3 portrait, classic, plain background, view on the routes. */
export function hebrewPoster(overrides: Partial<Poster> = {}): Poster {
  const base = createPoster({
    id: 'hebrew',
    now: new Date('2026-12-09T00:00:00Z'),
    basemap: PLAIN_BASEMAP,
  });
  return {
    ...base,
    name: 'Dan',
    networks: [DAN],
    routes: ROUTES,
    stops: STOPS,
    text: { title: 'קווי דן', subtitle: 'Dan · תל אביב-יפו' },
    view: { center: [34.7775, 32.063], zoom: 14.2, bearing: 0 },
    ...overrides,
  };
}
