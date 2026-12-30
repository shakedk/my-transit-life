import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  networkSummarySchema,
  routeGeometrySchema,
  routeSummarySchema,
  stopSummarySchema,
} from '@/domain/network';
import { lineLengthMeters, lineProjector } from '../geo';
import {
  cleanText,
  compareRoutes,
  GENERIC_ATTRIBUTION,
  gtfsFeedIds,
  LICENSE_CHECK_NOTE,
  networkCredit,
  saleUse,
  MAX_SEARCH_RESULTS,
  normalizeRouteDetail,
  normalizeRoutes,
  normalizeStops,
  placeOf,
  rankFeeds,
  routeKey,
  routeMode,
  toHexColor,
  toNetworkList,
  toNetworkSummary,
  TRANSITLAND_CREDIT,
} from './normalize';
import {
  feedsEnvelope,
  operatorsEnvelope,
  parseEach,
  rawFeedSchema,
  rawOperatorSchema,
  rawRouteSchema,
  rawStopSchema,
  routesEnvelope,
  type RawFeed,
  type RawRoute,
} from './schemas';
import { fixture } from './test-fixtures';

const BVG = 'o-u33d-berlinerverkehrsbetriebe';
const DELFI = 'f-delfi~de';
const VBB = 'f-u3-günterangergüterverkehrsgmbh~coomnibusvermietungkg~fritzbeh';

const operators = (name: 'operatorsBvg') =>
  parseEach(operatorsEnvelope.parse(fixture(name)).operators, rawOperatorSchema);
const routes = (name: 'routesPage1' | 'routesLastPage' | 'ubahnTwoFeeds' | 'bus100Detail') =>
  parseEach(routesEnvelope.parse(fixture(name)).routes, rawRouteSchema);
const feeds = (name: 'feedDelfi' | 'feedVbb') =>
  parseEach(feedsEnvelope.parse(fixture(name)).feeds, rawFeedSchema);

function rawRoute(over: Partial<RawRoute> & { id: number }): RawRoute {
  return {
    onestop_id: 'r-u33d-x',
    route_short_name: 'X',
    route_long_name: null,
    route_type: 3,
    route_color: null,
    route_text_color: null,
    feed_version: { feed: { id: 1, onestop_id: 'f-a' } },
    ...over,
  };
}

/** Another record of `route` (one more timetable), without colors. */
function copy(route: RawRoute, id: number, onestopId = route.onestop_id): RawRoute {
  return { ...route, id, onestop_id: onestopId, route_color: null, route_text_color: null };
}

/** A route_stops entry. */
function routeStop(id: number, coordinates: number[]) {
  return { stop: { id, stop_name: `S${id}`, geometry: { type: 'Point', coordinates } } };
}

describe('cleanText', () => {
  it('turns null and blank text into an empty string', () => {
    expect(cleanText(null)).toBe('');
    expect(cleanText(undefined)).toBe('');
    expect(cleanText(' \n\t ')).toBe('');
  });

  it('collapses whitespace and caps the length without splitting an emoji', () => {
    expect(cleanText('  S+U   Alexanderplatz\n(Berlin) ')).toBe('S+U Alexanderplatz (Berlin)');
    expect(cleanText('a'.repeat(300))).toHaveLength(200);
    expect(cleanText(`${'a'.repeat(9)}🚇`, 10)).toBe('a'.repeat(9));
  });
});

describe('toHexColor', () => {
  it('rejects null, empty, short, long and non-hex values', () => {
    for (const bad of [null, undefined, '', '7DAD4', '7DAD4CC', 'red', 'GGGGGG', '#12345']) {
      expect(toHexColor(bad)).toBeNull();
    }
  });

  it('adds the # and uppercases', () => {
    expect(toHexColor('7dad4c')).toBe('#7DAD4C');
    expect(toHexColor('#224f86')).toBe('#224F86');
    expect(toHexColor(' FFFFFF ')).toBe('#FFFFFF');
  });
});

describe('routeMode', () => {
  it('maps basic and extended GTFS codes, and falls back to route_type_basic', () => {
    expect(routeMode(700, 3)).toBe('bus');
    expect(routeMode(400, 1)).toBe('subway');
    expect(routeMode(900)).toBe('tram');
    expect(routeMode(1000, 4)).toBe('ferry');
    expect(routeMode(1)).toBe('subway');
    expect(routeMode(1700, 3)).toBe('bus');
    expect(routeMode(1700, null)).toBe('other');
  });
});

describe('networks', () => {
  it('maps the BVG search result', () => {
    const [bvg] = operators('operatorsBvg');
    const summary = toNetworkSummary(bvg!);
    expect(summary).toEqual({
      id: BVG,
      name: 'Berliner Verkehrsbetriebe',
      shortName: 'BVG',
      place: 'Berlin, Germany',
      source: 'transitland',
      attribution: GENERIC_ATTRIBUTION,
    });
    expect(networkSummarySchema.parse(summary)).toEqual(summary);
  });

  it('maps an operator with no short name', () => {
    const [bvg] = operators('operatorsBvg');
    for (const shortName of [null, undefined, ' ']) {
      expect(toNetworkSummary({ ...bvg!, short_name: shortName })).toMatchObject({
        id: BVG,
        shortName: null,
        place: 'Berlin, Germany',
      });
    }
  });

  it('lists only valid operators, each once, capped', () => {
    const [bvg] = operators('operatorsBvg');
    const bad = { ...bvg!, onestop_id: 'not-an-id' };
    const many = Array.from({ length: 80 }, (_, i) => ({ ...bvg!, onestop_id: `o-u33d-op${i}` }));
    expect(toNetworkList([bad, bvg!, bvg!]).map((n) => n.id)).toEqual([BVG]);
    expect(toNetworkList(many)).toHaveLength(MAX_SEARCH_RESULTS);
  });

  it('falls back to the short name, then the id, for a missing name', () => {
    expect(toNetworkSummary({ onestop_id: 'o-u33d-x', name: ' ', short_name: 'X' })?.name).toBe(
      'X',
    );
    expect(toNetworkSummary({ onestop_id: 'o-u33d-x' })?.name).toBe('o-u33d-x');
  });

  it('finds a place without a city, or none', () => {
    expect(placeOf({ onestop_id: 'o-u33d-x' })).toBeNull();
    expect(
      placeOf({
        onestop_id: 'o-u33d-x',
        agencies: [{ places: [{ adm0_name: 'Germany', adm1_name: 'Berlin', city_name: null }] }],
      }),
    ).toBe('Berlin, Germany');
  });

  it("lists BVG's static GTFS feeds, not its realtime one", () => {
    const [bvg] = operators('operatorsBvg');
    expect(gtfsFeedIds(bvg!)).toEqual([VBB, DELFI]);
  });
});

/** BVG's credit from `feedList`. */
function credit(feedList: Parameters<typeof networkCredit>[0]['feeds'], missing = false) {
  return networkCredit({ operatorName: 'BVG', operatorId: 'o-u33d-bvg', feeds: feedList, missing });
}

const feed = (license: Record<string, string>): RawFeed => ({
  onestop_id: 'f-test',
  name: 'Test feed',
  license,
});

describe('saleUse', () => {
  const yes = { commercial_use_allowed: 'yes', create_derived_product: 'yes' };

  it('allows sales when every feed says yes to commercial use and derived products', () => {
    expect(saleUse([feed(yes), feed(yes)], false)).toBe('allowed');
  });

  it('forbids sales when any feed says no, even under an open license', () => {
    expect(saleUse([feed(yes), feed({ ...yes, create_derived_product: 'no' })], false)).toBe(
      'forbidden',
    );
    expect(
      saleUse([feed({ spdx_identifier: 'CC-BY-4.0', commercial_use_allowed: 'no' })], false),
    ).toBe('forbidden');
  });

  it('reads an empty answer as yes under an open license id or URL', () => {
    // As Transitland has VBB's feed: CC-BY-4.0, flags partly empty.
    expect(
      saleUse([feed({ spdx_identifier: 'CC-BY-4.0', create_derived_product: 'yes' })], false),
    ).toBe('allowed');
    expect(saleUse([feed({ url: 'https://creativecommons.org/licenses/by/4.0/' })], false)).toBe(
      'allowed',
    );
    expect(saleUse([feed({ url: 'https://creativecommons.org/licenses/by-nc/4.0/' })], false)).toBe(
      'unknown',
    );
  });

  it('is unknown when an answer is empty with no open license, a feed was missed, or none read', () => {
    expect(saleUse([feed({ commercial_use_allowed: 'yes' })], false)).toBe('unknown');
    expect(saleUse([feed(yes)], true)).toBe('unknown');
    expect(saleUse([], false)).toBe('unknown');
  });
});

describe('networkCredit', () => {
  it("uses DELFI's own text and builds one for VBB, which has none", () => {
    const { text, complete } = credit([...feeds('feedDelfi'), ...feeds('feedVbb')]);
    expect(text).toContain('Data source: DELFI e.V. (www.delfi.de)');
    expect(text).toContain('(c) OpenStreetMap contributors');
    expect(text).toContain('Data: unternehmen.vbb.de, CC-BY-4.0.');
    expect(text.endsWith(TRANSITLAND_CREDIT)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(500);
    expect(complete).toBe(true);
  });

  it('skips feeds that need no attribution and repeats no text', () => {
    const free = {
      onestop_id: 'f-free',
      name: 'Free',
      license: { use_without_attribution: 'yes', attribution_text: '' },
    };
    const delfi = feeds('feedDelfi');
    const { text } = credit([free, ...delfi, ...delfi]);
    expect(text).not.toContain('Free');
    expect(text.match(/DELFI e\.V\./gu)).toHaveLength(1);
  });

  it('names the operator when no feed asks for a text of its own', () => {
    const free = { onestop_id: 'f-free', license: { use_without_attribution: 'yes' } };
    expect(credit([free])).toEqual({ text: `Data: BVG. ${TRANSITLAND_CREDIT}`, complete: true });
  });

  it('asks to check the license when one could not be read', () => {
    const { text, complete } = credit(feeds('feedDelfi'), true);
    expect(complete).toBe(false);
    expect(text).toContain('DELFI');
    expect(
      text.endsWith(`${LICENSE_CHECK_NOTE} https://www.transit.land/operators/o-u33d-bvg`),
    ).toBe(true);
    expect(credit([], true).text).toContain(LICENSE_CHECK_NOTE);
  });

  it('asks to check the license when a feed has no terms on record', () => {
    const unknown = { onestop_id: 'f-x', name: 'Mystery feed', license: null };
    const { text, complete } = credit([unknown]);
    expect(complete).toBe(false);
    expect(text).toContain('Data: Mystery feed.');
    expect(text).toContain(LICENSE_CHECK_NOTE);
  });

  it('caps a long credit at 500 characters and then says to check the license', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      onestop_id: `f-${i}`,
      license: { attribution_text: `Feed ${i} ${'x'.repeat(60)}` },
    }));
    const { text, complete } = credit(many);
    expect(text.length).toBeLessThanOrEqual(500);
    expect(complete).toBe(false);
    expect(text).toContain(LICENSE_CHECK_NOTE);
  });
});

describe('normalizeRoutes', () => {
  it('returns nothing for no records', () => {
    expect(normalizeRoutes([], BVG)).toEqual([]);
  });

  it('keeps one record per U-Bahn line when two feeds send them, with colors', () => {
    const records = routes('ubahnTwoFeeds');
    expect(records).toHaveLength(18);
    // Same count from each feed, so the feed with colors (VBB) wins.
    expect(rankFeeds(records)).toEqual([VBB, DELFI]);
    const lines = normalizeRoutes(records, BVG);
    expect(lines.map((r) => r.shortName)).toEqual([
      'U1',
      'U2',
      'U3',
      'U4',
      'U5',
      'U6',
      'U7',
      'U8',
      'U9',
    ]);
    expect(lines[0]).toEqual({
      id: '174820673',
      onestopId: 'r-u33d-u1',
      networkId: BVG,
      shortName: 'U1',
      longName: '',
      mode: 'subway',
      color: '#7DAD4C',
      textColor: '#FFFFFF',
    });
    for (const line of lines) expect(routeSummarySchema.parse(line)).toEqual(line);
  });

  it("prefers the feed with more routes and borrows the other feed's colors", () => {
    // DELFI's first page adds 100 DELFI routes, so DELFI is now the main feed.
    const lines = normalizeRoutes([...routes('ubahnTwoFeeds'), ...routes('routesPage1')], BVG);
    const u1 = lines.find((r) => r.shortName === 'U1' && r.mode === 'subway');
    expect(u1).toMatchObject({ id: '174089339', color: '#7DAD4C', textColor: '#FFFFFF' });
  });

  it('merges lines repeated per timetable and their short variants', () => {
    // Some feeds (the UK's BODS) hold one record per timetable, plus a short variant with
    // another Onestop id. Here: BVG's U1 and U2 from the recording, copied that way.
    const delfi = routes('ubahnTwoFeeds').filter((r) => r.feed_version?.feed?.onestop_id === DELFI);
    const u1 = delfi.find((r) => r.route_short_name === 'U1');
    const u2 = delfi.find((r) => r.route_short_name === 'U2');
    const records = [
      // The short variant has the lowest id, but the most common Onestop id wins first.
      copy(u1!, 5, 'r-u33dc-u1'),
      copy(u1!, 9),
      copy(u1!, 7),
      copy(u1!, 8),
      copy(u2!, 12),
      copy(u2!, 6),
    ];
    const lines = normalizeRoutes(records, BVG);
    expect(lines.map((r) => [r.shortName, r.id, r.onestopId])).toEqual([
      ['U1', '7', u1!.onestop_id],
      ['U2', '6', u2!.onestop_id],
    ]);
    expect(lines.every((r) => r.color === null && r.mode === 'subway')).toBe(true);
  });

  it('keeps a bus and a tram that share an Onestop id apart; U-Bahn, then trams, then buses', () => {
    const lines = normalizeRoutes([...routes('routesPage1'), ...routes('routesLastPage')], BVG);
    const m8 = lines.filter((r) => r.onestopId === 'r-u33d-m8');
    expect(m8.map((r) => [r.mode, r.id])).toEqual([
      ['tram', '174089291'],
      ['bus', '174089289'],
    ]);
    expect(new Set(lines.map((r) => r.id)).size).toBe(lines.length);
    const modes = [...new Set(lines.map((r) => r.mode))];
    expect(modes).toEqual(['subway', 'tram', 'bus']);
    expect(lines.slice(0, 9).every((r) => r.mode === 'subway')).toBe(true);
  });

  it('drops a repeated numeric id and sorts names naturally, empty names last', () => {
    const lines = normalizeRoutes(
      [
        rawRoute({ id: 1, route_short_name: 'M10' }),
        rawRoute({ id: 2, route_short_name: 'M2' }),
        rawRoute({ id: 2, route_short_name: 'M2' }),
        rawRoute({ id: 3, route_short_name: '', route_long_name: '', onestop_id: 'r-u33d-y' }),
        rawRoute({ id: 4, route_short_name: '100' }),
      ],
      BVG,
    );
    expect(lines.map((r) => r.id)).toEqual(['4', '2', '1', '3']);
  });

  it('keeps unnamed routes apart by Onestop id', () => {
    const a = rawRoute({ id: 1, route_short_name: null, onestop_id: 'r-u33d-a' });
    const b = rawRoute({ id: 2, route_short_name: null, onestop_id: 'r-u33d-b' });
    expect(routeKey(a)).not.toBe(routeKey(b));
    expect(normalizeRoutes([a, b], BVG)).toHaveLength(2);
  });

  it('sets a bad Onestop id to null instead of dropping the route', () => {
    const [line] = normalizeRoutes([rawRoute({ id: 9, onestop_id: 'bad id' })], BVG);
    expect(line?.onestopId).toBeNull();
  });

  it('compares modes first', () => {
    const [bus] = normalizeRoutes([rawRoute({ id: 1, route_type: 3 })], BVG);
    const [tram] = normalizeRoutes([rawRoute({ id: 2, route_type: 0 })], BVG);
    expect(compareRoutes(tram!, bus!)).toBeLessThan(0);
  });
});

describe('normalizeRouteDetail', () => {
  it('cleans the bus 100 shape and sorts its stops along the longest line', () => {
    const [record] = routes('bus100Detail');
    const detail = normalizeRouteDetail(record!);
    expect(routeGeometrySchema.parse(detail.geometry)).toEqual(detail.geometry);
    expect(detail.geometry.routeId).toBe('174089541');

    const lines = detail.geometry.geometry.coordinates;
    const lengths = lines.map((line) => lineLengthMeters(line));
    expect(lengths).toEqual(lengths.toSorted((a, b) => b - a));

    expect(detail.stops).toHaveLength(38);
    for (const stop of detail.stops) expect(stopSummarySchema.parse(stop)).toEqual(stop);
    const project = lineProjector(lines[0]!);
    const along = detail.stops.map((stop) => project(stop.position).along);
    expect(along).toEqual(along.toSorted((a, b) => a - b));
    // The 100 runs between Alexanderplatz (Memhardstr.) and Zoo (Hertzallee): its termini end
    // the list, not stops from the middle (as in the feed's id order).
    expect([detail.stops[0]!.name, detail.stops.at(-1)!.name]).toEqual([
      'Hertzallee (Berlin)',
      'Memhardstr. (Berlin)',
    ]);
  });

  it('throws not-found for a route with no usable shape', () => {
    for (const geometry of [undefined, null, { type: 'MultiLineString', coordinates: [] }]) {
      expect(() => normalizeRouteDetail(rawRoute({ id: 1, geometry }))).toThrow(
        expect.objectContaining({ code: 'not-found' }),
      );
    }
  });

  it('drops bad and repeated stops', () => {
    const stop = routeStop;
    const detail = normalizeRouteDetail(
      rawRoute({
        id: 1,
        geometry: {
          type: 'LineString',
          coordinates: [
            [13, 52],
            [13, 52.1],
          ],
        },
        route_stops: [stop(1, [13, 52.05]), stop(1, [13, 52.05]), stop(2, [500, 0]), { stop: 7 }],
      }),
    );
    expect(detail.stops.map((s) => s.id)).toEqual(['1']);
  });
});

describe('normalizeStops (the /stops shape, with stations and Onestop ids)', () => {
  it('keeps the parent station and the Onestop id (U1, two feeds)', () => {
    const body = z.object({ stops: z.array(z.unknown()) }).parse(fixture('stopsU1TwoFeeds'));
    const raw = parseEach(body.stops, rawStopSchema);
    const stops = normalizeStops(raw);
    expect(stops).toHaveLength(54);
    expect(stops[0]).toEqual({
      id: '2749105135',
      onestopId: 's-u33ddn1ngz-suwarschauerstrberlin',
      name: 'S+U Warschauer Str. (Berlin)',
      station: 'S+U Warschauer Str. (Berlin)',
      position: [13.448802, 52.504862],
    });
  });

  it('names a nameless stop after its station or its id', () => {
    const geometry = { type: 'Point' as const, coordinates: [13, 52] };
    const [a, b] = normalizeStops([
      { id: 1, stop_name: '', parent: { stop_name: 'Station' }, geometry },
      { id: 2, geometry },
    ]);
    expect(a?.name).toBe('Station');
    expect(b?.name).toBe('Stop 2');
  });
});
