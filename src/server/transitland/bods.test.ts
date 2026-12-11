// UK Bus Open Data (BODS) stays hidden unless TRANSITLAND_ALLOW_BODS=1: search, one network,
// route lists and a route's shape and stops, against a fake Transitland answering recorded and
// synthetic records (fixtures/, see test-fixtures.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema } from '@/domain/network';
import { createApiContext } from '../context';
import { handleNetwork, handleNetworks, handleStops, networkResponseSchema } from '../handlers';
import {
  BODS_FEED_ID,
  bodsAllowedFromEnv,
  bodsHidden,
  isBodsFeed,
  isBodsFeedId,
  isBodsOperator,
  isBodsRoute,
} from './bods';
import { createTransitlandClient } from './client';
import {
  feedsEnvelope,
  operatorsEnvelope,
  parseEach,
  rawFeedSchema,
  rawOperatorSchema,
  rawRouteSchema,
  routesEnvelope,
  type RawFeed,
} from './schemas';
import { createTransitlandService } from './service';
import { fixture, networkFailure, urlOf } from './test-fixtures';

// context.ts is marked `import 'server-only'`, which only Next.js resolves.
vi.mock('server-only', () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
});

/** BODS only (recorded). */
const LONDON = 'o-u10-stagecoachlondon';
const EAST = 'o-u12-stagecoacheast';
/** A US operator with "Stagecoach" in its name, on an Amtrak feed (recorded). */
const EXPRESS = 'o-9tb-stagecoachexpress';
/** Synthetic: one BODS feed and one other feed. */
const MIXED = 'o-gcpv-mixedbuses';
const OTHER_FEED = 'f-gcpv-example~london';
/** Synthetic: its only feed has another id, but BODS's address. */
const RENAMED = 'o-gcpv-renamedfeed';
const RENAMED_FEED = 'f-gcpv-renamed~bods';
const BODS_ROUTE = '900000101';

/** A feed record with these `urls` and no license. */
const feed = (urls: unknown): RawFeed =>
  rawFeedSchema.parse({ onestop_id: 'f-x', urls, license: null });

const bodsFeedRecord = (): RawFeed =>
  parseEach(feedsEnvelope.parse(fixture('feedBods')).feeds, rawFeedSchema)[0]!;

const operator = (onestopId: string, name: string, feeds: [string, string | null][]) => ({
  onestop_id: onestopId,
  name,
  short_name: null,
  agencies: [{ places: [{ adm0_name: 'United Kingdom', city_name: 'London' }] }],
  feeds: feeds.map(([id, feedName]) => ({ onestop_id: id, name: feedName, spec: 'GTFS' })),
});

function operators(): unknown[] {
  return [
    ...operatorsEnvelope.parse(fixture('operatorsStagecoach')).operators,
    operator(MIXED, 'Mixed Buses', [
      [BODS_FEED_ID, 'United Kingdom Department for Transport Bus Open Data Service'],
      [OTHER_FEED, 'Example London feed'],
    ]),
    operator(RENAMED, 'Renamed Feed Buses', [[RENAMED_FEED, null]]),
  ];
}

const otherFeed = {
  onestop_id: OTHER_FEED,
  name: 'Example London feed',
  urls: { static_current: 'https://example.org/gtfs.zip', static_historic: [] },
  license: { attribution_text: 'Contains example data.', use_without_attribution: 'no' },
};

/** A fake Transitland: recorded BODS records plus the synthetic operators above. */
function transitland(url: URL): unknown {
  const path = url.pathname.replace('/api/v2/rest/', '');
  const id = url.searchParams.get('onestop_id');
  if (path === 'operators' && url.searchParams.has('search')) return { operators: operators() };
  if (path === 'operators') {
    return {
      operators: operators().filter(
        (op) => rawOperatorSchema.safeParse(op).data?.onestop_id === id,
      ),
    };
  }
  if (path === 'feeds' && id === BODS_FEED_ID) return fixture('feedBods');
  if (path === 'feeds' && id === OTHER_FEED) return { feeds: [otherFeed] };
  if (path === 'feeds' && id === RENAMED_FEED) {
    return { feeds: [{ ...bodsFeedRecord(), onestop_id: RENAMED_FEED }] };
  }
  if (path === 'routes') {
    const routes = routesEnvelope.parse(fixture('routesBods')).routes;
    const network = url.searchParams.get('operator_onestop_id');
    // Stagecoach London's records are the BODS ones; the mixed operator has all three.
    if (network === LONDON) return { routes: routes.slice(0, 2) };
    if (network === MIXED) return { routes };
    return { routes: [] };
  }
  if (path === `routes/${BODS_ROUTE}`) return fixture('routeBodsDetail');
  return undefined;
}

function fakeFetch() {
  return vi.fn<typeof fetch>((input) => {
    const body = transitland(urlOf(input));
    return Promise.resolve(
      body === undefined
        ? new Response('{"error":"not found"}', { status: 404 })
        : Response.json(body),
    );
  });
}

function setup(allowBods?: boolean) {
  const fetchMock = fakeFetch();
  const client = createTransitlandClient({ apiKey: 'k', fetch: fetchMock, log: () => undefined });
  const service = createTransitlandService({
    client,
    log: () => undefined,
    ...(allowBods === undefined ? {} : { allowBods }),
  });
  const asked = () => fetchMock.mock.calls.map(([input]) => urlOf(input));
  return { service, fetchMock, asked };
}

/** How a call failed, as "code: message". */
async function failure(promise: Promise<unknown>): Promise<string> {
  const error = await networkFailure(promise);
  return `${error.code}: ${error.message}`;
}
const HIDDEN_NETWORK = `not-found: ${bodsHidden('network').message}`;
const HIDDEN_ROUTE = `not-found: ${bodsHidden('route').message}`;

const apiContext = () =>
  createApiContext({
    apiKey: 'bods-test-key-0000',
    fetch: fakeFetch(),
    log: () => undefined,
    trustProxy: { kind: 'none' },
  });
const get = (path: string) => new Request(`http://localhost${path}`);

describe('recognising BODS', () => {
  it('knows the feed by its Onestop id, and by its address when the id is another', () => {
    const recorded = bodsFeedRecord();
    expect(recorded.onestop_id).toBe(BODS_FEED_ID);
    expect(isBodsFeed(recorded)).toBe(true);
    expect(isBodsFeed({ ...recorded, onestop_id: 'f-gb~renamed' })).toBe(true);
    const licenseOnly = { onestop_id: 'f-x', name: null, urls: null, license: recorded.license };
    expect(isBodsFeed(licenseOnly)).toBe(true);
  });

  it('leaves other feeds alone, lookalike and malformed addresses too', () => {
    const delfi = parseEach(feedsEnvelope.parse(fixture('feedDelfi')).feeds, rawFeedSchema)[0]!;
    expect(isBodsFeed(delfi)).toBe(false);
    expect(isBodsFeed(feed({ static_current: 'https://bus-data.dft.gov.uk.example.com/' }))).toBe(
      false,
    );
    expect(isBodsFeed(feed({ static_current: 'https://example.org/bus-data.dft.gov.uk' }))).toBe(
      false,
    );
    expect(isBodsFeed(feed({ static_current: 'not a url', static_historic: [42, null] }))).toBe(
      false,
    );
    // A malformed `urls` is dropped, not the feed.
    expect(feed('junk').urls).toBeNull();
  });

  it('matches the id exactly, or with a ~ variant', () => {
    expect(isBodsFeedId(BODS_FEED_ID)).toBe(true);
    expect(isBodsFeedId(`${BODS_FEED_ID}~rt`)).toBe(true);
    expect(isBodsFeedId(`${BODS_FEED_ID}x`)).toBe(false);
    expect(isBodsFeedId('f-delfi~de')).toBe(false);
    for (const nothing of [null, undefined, '']) expect(isBodsFeedId(nothing)).toBe(false);
  });

  it('hides an operator only when all its GTFS feeds are BODS', () => {
    const ops = parseEach(operators(), rawOperatorSchema);
    const hidden = ops.filter(isBodsOperator).map((op) => op.onestop_id);
    expect(hidden).toEqual([EAST, LONDON]);
    expect(isBodsOperator(rawOperatorSchema.parse({ onestop_id: 'o-x-none', feeds: [] }))).toBe(
      false,
    );
  });

  it('knows a BODS route by its feed', () => {
    const routes = parseEach(routesEnvelope.parse(fixture('routesBods')).routes, rawRouteSchema);
    expect(routes.map(isBodsRoute)).toEqual([true, true, false]);
  });

  it('says why it is hidden', () => {
    expect(bodsHidden('network').message).toBe(
      "This network's data comes from the UK Bus Open Data Service (BODS), which this app does " +
        'not show until it is registered with the Department for Transport.',
    );
    expect(bodsHidden('route').message).toContain("This route's data comes from");
  });

  it('is shown only for TRANSITLAND_ALLOW_BODS=1', () => {
    expect(bodsAllowedFromEnv({})).toBe(false);
    for (const value of ['', '0', 'true', 'yes', '11']) {
      expect(bodsAllowedFromEnv({ TRANSITLAND_ALLOW_BODS: value })).toBe(false);
    }
    expect(bodsAllowedFromEnv({ TRANSITLAND_ALLOW_BODS: '1' })).toBe(true);
    expect(bodsAllowedFromEnv({ TRANSITLAND_ALLOW_BODS: ' 1\n' })).toBe(true);
  });
});

describe('the service, by default', () => {
  it('leaves BODS-only operators out of a search', async () => {
    const { service } = setup();
    const found = await service.searchNetworks('stagecoach');
    expect(found.map((n) => n.id)).toEqual([EXPRESS, MIXED, RENAMED]);
  });

  it('answers a notice for a BODS-only network, without reading its feed', async () => {
    const { service, asked } = setup();
    expect(await failure(service.getNetwork(LONDON))).toBe(HIDDEN_NETWORK);
    expect(asked().map((u) => u.pathname)).toEqual(['/api/v2/rest/operators']);
    // Kept like any "not found": asking again costs nothing.
    expect(await failure(service.getNetwork(LONDON))).toBe(HIDDEN_NETWORK);
    expect(asked()).toHaveLength(1);
  });

  it("hides a network whose only feed has BODS's address, whatever its id", async () => {
    const { service } = setup();
    expect(await failure(service.getNetwork(RENAMED))).toBe(HIDDEN_NETWORK);
  });

  it('keeps a network with other feeds, crediting only those', async () => {
    const { service, asked } = setup();
    const { network } = await service.getNetwork(MIXED);
    expect(network.attribution).toContain('Contains example data.');
    expect(network.attribution).not.toContain('Bus Open Data');
    const feeds = asked().filter((u) => u.pathname.endsWith('/feeds'));
    expect(feeds.map((u) => u.searchParams.get('onestop_id'))).toEqual([OTHER_FEED]);
  });

  it("lists only a mixed network's other routes, and refuses a BODS-only list", async () => {
    const { service } = setup();
    expect((await service.listRoutes(MIXED)).map((r) => r.shortName)).toEqual(['X26']);
    expect(await failure(service.listRoutes(LONDON))).toBe(HIDDEN_NETWORK);
  });

  it("refuses a BODS route's shape and stops", async () => {
    const { service } = setup();
    expect(await failure(service.getRouteGeometry(BODS_ROUTE))).toBe(HIDDEN_ROUTE);
    expect(await failure(service.listStops(BODS_ROUTE))).toBe(HIDDEN_ROUTE);
  });
});

describe('the service with allowBods (TRANSITLAND_ALLOW_BODS=1)', () => {
  it('shows BODS networks, routes and stops', async () => {
    const { service } = setup(true);
    const found = await service.searchNetworks('stagecoach');
    expect(found.map((n) => n.id)).toEqual([EXPRESS, EAST, LONDON, MIXED, RENAMED]);
    const { network } = await service.getNetwork(LONDON);
    // BODS's license record asks for no attribution: the operator is named.
    expect(network.attribution).toContain('Data: Stagecoach London.');
    expect((await service.listRoutes(LONDON)).map((r) => r.shortName)).toEqual(['25', '86']);
    expect((await service.listRoutes(MIXED)).map((r) => r.shortName)).toEqual(['25', '86', 'X26']);
    expect((await service.getRouteGeometry(BODS_ROUTE)).routeId).toBe(BODS_ROUTE);
    expect((await service.listStops(BODS_ROUTE)).map((s) => s.name)).toEqual([
      'Oxford Circus',
      'Holborn Station',
    ]);
    expect((await service.getNetwork(RENAMED)).network.id).toBe(RENAMED);
  });
});

describe('the API', () => {
  it('answers 404 with the notice for a hidden network, and hides it from search', async () => {
    const response = await handleNetwork(get(`/api/network?id=${LONDON}`), apiContext());
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const { error } = apiErrorSchema.parse(await response.json());
    expect(error.message).toContain('UK Bus Open Data Service (BODS)');

    const stops = await handleStops(get(`/api/stops?route=${BODS_ROUTE}`), apiContext());
    expect(stops.status).toBe(404);

    const search = await handleNetworks(get('/api/networks?search=stagecoach'), apiContext());
    expect(JSON.stringify(await search.json())).not.toContain(LONDON);
  });

  it('shows them when TRANSITLAND_ALLOW_BODS=1', async () => {
    vi.stubEnv('TRANSITLAND_ALLOW_BODS', '1');
    const response = await handleNetwork(get(`/api/network?id=${LONDON}`), apiContext());
    expect(response.status).toBe(200);
    expect(networkResponseSchema.parse(await response.json()).network.id).toBe(LONDON);
  });
});
