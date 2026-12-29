import { describe, expect, it } from 'vitest';
import type { LonLat } from '@/domain/geo';
import type { RouteSummary, StopSummary } from '@/domain/network';
import {
  createPoster,
  parsePoster,
  PLAIN_BASEMAP,
  POSTER_LIMITS,
  posterRouteSchema,
  posterStopSchema,
  type PosterRoute,
  type PosterStop,
} from '@/domain/poster';
import { distanceMeters, lineLengthMeters } from './geometry';
import { pickRouteColor } from './palette';
import { BVG_SAMPLE, diskSampleProvider } from './test-samples';
import {
  baseName,
  mergePosterStops,
  moreComplete,
  OFF_LINE_METERS,
  offLineStopIds,
  PLATFORM_MERGE_METERS,
  PREFIX_MERGE_METERS,
  removeRouteStops,
  sameStation,
  sharedSuffix,
  startsWithName,
  stopLabels,
  toPosterNetwork,
  toPosterRoute,
  toPosterStops,
  withoutModePrefix,
} from './to-poster';

const samples = diskSampleProvider();

async function sampleRoute(networkId: string, shortName: string) {
  const routes = await samples.listRoutes(networkId);
  const route = routes.find((r) => r.shortName === shortName);
  if (!route) throw new Error(`No sample route ${shortName}`);
  const [geometry, stops] = await Promise.all([
    samples.getRouteGeometry(route.id),
    samples.listStops(route.id),
  ]);
  return { route, geometry, stops };
}

function stop(id: string, name: string, position: LonLat, station: string | null = null) {
  const summary: StopSummary = { id, onestopId: null, name, station, position };
  return summary;
}

/** `position` moved `meters` north (south when negative). */
function north([lon, lat]: LonLat, meters: number): LonLat {
  return [lon, lat + meters / 111_195];
}

/** A stop name compared without its qualifiers and its mode prefix. */
const core = (name: string) => withoutModePrefix(baseName(name));

/** A poster route drawn along `lines`. */
function lineRoute(...lines: LonLat[][]): PosterRoute {
  return {
    id: 'r',
    networkId: 'o-u33d-test',
    onestopId: null,
    shortName: 'R',
    name: 'R',
    mode: 'tram',
    color: '#000000',
    geometry: { type: 'MultiLineString', coordinates: lines },
  };
}

describe('toPosterNetwork', () => {
  it('keeps the source and the credit', async () => {
    const network = await samples.getNetwork(BVG_SAMPLE);
    expect(toPosterNetwork(network)).toEqual({
      source: 'sample',
      id: BVG_SAMPLE,
      name: 'Berliner Verkehrsbetriebe',
      attribution: network.attribution,
    });
  });
});

describe('toPosterRoute', () => {
  it("keeps only the longest line and the feed's color", async () => {
    const { route, geometry } = await sampleRoute(BVG_SAMPLE, 'U1');
    const poster = toPosterRoute(route, geometry, '#000000');
    expect(posterRouteSchema.parse(poster)).toEqual(poster);
    expect(poster.color).toBe('#7DAD4C');
    expect(poster.name).toBe('U1');
    expect(poster.geometry.coordinates).toHaveLength(1);
    const longest = Math.max(...geometry.geometry.coordinates.map((l) => lineLengthMeters(l)));
    expect(lineLengthMeters(poster.geometry.coordinates[0]!)).toBe(longest);
  });

  it('uses the given color when the feed has none', async () => {
    const { route, geometry } = await sampleRoute(BVG_SAMPLE, 'M10');
    expect(route.color).toBeNull();
    const color = pickRouteColor(route, []);
    expect(toPosterRoute(route, geometry, color).color).toBe(color);
  });

  it("refuses another route's geometry", async () => {
    const u1 = await sampleRoute(BVG_SAMPLE, 'U1');
    const u2 = await sampleRoute(BVG_SAMPLE, 'U2');
    expect(() => toPosterRoute(u1.route, u2.geometry, '#000000')).toThrow(/Geometry of route/u);
  });
});

describe('labels', () => {
  it('drop a qualifier most stops repeat', () => {
    expect(
      stopLabels(['U Uhlandstr. (Berlin)', 'U Kurfürstendamm (Berlin)', 'Zoo (Berlin)']),
    ).toEqual(['U Uhlandstr.', 'U Kurfürstendamm', 'Zoo']);
    expect(
      stopLabels([
        'Kenton Underground Station',
        'South Kenton Station',
        'Warwick Avenue',
        'Baker Street Underground Station',
        'Oxford Circus Underground Station',
      ]),
    ).toEqual([
      'Kenton',
      'South Kenton Station',
      'Warwick Avenue',
      'Baker Street',
      'Oxford Circus',
    ]);
  });

  it('keep street names and short lists as they are', () => {
    const streets = ['Berliner Straße', 'Frankfurter Straße', 'Karl-Marx-Straße', 'Alexanderplatz'];
    expect(stopLabels(streets)).toEqual(streets);
    expect(sharedSuffix(['A (X)', 'B (X)'])).toBeNull();
    expect(sharedSuffix([])).toBeNull();
    expect(sharedSuffix(['A (X)', 'B (Y)', 'C (Z)', 'D'])).toBeNull();
  });

  it('compare stations without their qualifiers', () => {
    expect(baseName('S+U Zoologischer Garten Bhf (Berlin)')).toBe('s+u zoologischer garten');
    expect(baseName('South Kenton Underground Station')).toBe('south kenton');
    expect(baseName('South Kenton Station')).toBe('south kenton');
    expect(baseName('Edgware Road (Bakerloo) Underground Station')).toBe('edgware road');
    expect(baseName('Station')).toBe('station');
    expect(baseName('  ')).toBe('');
    // DELFI marks platforms and modes in brackets.
    expect(baseName('U Mehringdamm (Berlin) [Pos 7 Endstelle]')).toBe('u mehringdamm');
    expect(baseName('U Alexanderplatz (Berlin) [Tram]')).toBe('u alexanderplatz');
    expect(baseName('S+U Alexanderplatz Bhf/Memhardstr. (Berlin)')).toBe(
      's+u alexanderplatz bhf/memhardstr.',
    );
  });

  it('compare interchanges without their mode prefix', () => {
    expect(core('S+U Alexanderplatz Bhf (Berlin)')).toBe('alexanderplatz');
    expect(core('U Alexanderplatz (Berlin) [Tram]')).toBe('alexanderplatz');
    expect(core('S Westkreuz Bahnhof')).toBe('westkreuz');
    expect(core('U-Bhf Mehringdamm')).toBe('mehringdamm');
    expect(core('S-Bahnhof Neukölln')).toBe('neukölln');
    expect(core('U Stadtmitte')).toBe('stadtmitte');
    // Not a mode: a word, a lone letter, a lettered street ("U St NW" in Washington).
    expect(core('Ubahnhof')).toBe('ubahnhof');
    expect(core('U')).toBe('u');
    expect(core('U St NW & 14th St NW')).toBe('u st nw & 14th st nw');
    expect(core('S Street Station')).toBe('s street');
  });

  it('call the name whose prefix names more modes the more complete', () => {
    expect(moreComplete('S+U Alexanderplatz Bhf', 'U Alexanderplatz')).toBe(true);
    expect(
      moreComplete('S+U Alexanderplatz Bhf (Berlin)', 'U Alexanderplatz (Berlin) [Tram]'),
    ).toBe(true);
    expect(moreComplete('U Alexanderplatz', 'Alexanderplatz')).toBe(true);
    expect(moreComplete('U Alexanderplatz', 'S+U Alexanderplatz Bhf')).toBe(false);
    expect(moreComplete('U Alexanderplatz', 'S Alexanderplatz')).toBe(false);
    expect(moreComplete('S+U Alexanderplatz Bhf/Memhardstr.', 'U Alexanderplatz')).toBe(false);
    expect(moreComplete('S+U', 'U')).toBe(false);
  });
});

describe('one station (sameStation)', () => {
  const alex: LonLat = [13.4127, 52.521];
  const bhf = { name: 'S+U Alexanderplatz Bhf (Berlin)', position: alex };
  /** A stop named `name`, `meters` north of `alex`. */
  const at = (name: string, meters: number) => ({ name, position: north(alex, meters) });

  it('starts a name only with a whole word or more, at least four characters long', () => {
    expect(startsWithName('s+u alexanderplatz bhf/memhardstr.', 's+u alexanderplatz')).toBe(true);
    expect(startsWithName('u hermannplatz/urbanstr.', 'u hermannplatz')).toBe(true);
    expect(startsWithName('philharmonie süd', 'philharmonie')).toBe(true);
    expect(startsWithName('u kurfürstendamm', 'u kurfürsten')).toBe(false);
    expect(startsWithName('s+u alexanderplatz', 's+u alexanderplatz')).toBe(false);
    expect(startsWithName('s+u alexanderplatz', 's+u alexanderplatz bhf/memhardstr.')).toBe(false);
    expect(startsWithName('zoo garten', 'zoo')).toBe(false);
    expect(startsWithName('a', '')).toBe(false);
  });

  it("merges an interchange's stops named after their street, within PREFIX_MERGE_METERS", () => {
    const street = 'S+U Alexanderplatz Bhf/Memhardstr. (Berlin)';
    expect(sameStation(bhf, at(street, PREFIX_MERGE_METERS - 10))).toBe(true);
    expect(sameStation(at(street, -(PREFIX_MERGE_METERS - 10)), bhf)).toBe(true);
    expect(sameStation(bhf, at(street, PREFIX_MERGE_METERS + 10))).toBe(false);
  });

  it('still merges the same name within PLATFORM_MERGE_METERS', () => {
    const same = 'S+U Alexanderplatz Bhf';
    expect(sameStation(bhf, at(same, PLATFORM_MERGE_METERS - 10))).toBe(true);
    expect(sameStation(bhf, at(same, PLATFORM_MERGE_METERS + 10))).toBe(false);
  });

  it('ignores the mode prefix and "Bhf", still only within PREFIX_MERGE_METERS', () => {
    const u = 'U Alexanderplatz';
    const su = 'S+U Alexanderplatz Bhf';
    // 280 m: farther than the same-name rule allows, close enough for the prefix rule.
    expect(sameStation(at(su, 0), at(u, PREFIX_MERGE_METERS - 20))).toBe(true);
    expect(sameStation(at(u, 0), at(su, -(PREFIX_MERGE_METERS - 20)))).toBe(true);
    expect(sameStation(at(su, 0), at('U Alexanderplatz/Grunerstr.', 100))).toBe(true);
    expect(sameStation(at('U-Bhf Alexanderplatz', 0), at(su, 100))).toBe(true);
    // Never farther, and never a different name once the prefixes are gone.
    expect(sameStation(at(su, 0), at(u, PREFIX_MERGE_METERS + 10))).toBe(false);
    expect(sameStation(at(su, 0), at('U Alexanderstr.', 20))).toBe(false);
    expect(sameStation(at('U Rathaus Spandau', 0), at('S+U Rathaus Steglitz', 20))).toBe(false);
    // Lettered streets are not modes: two streets two blocks apart.
    expect(sameStation(at('U St NW & 14th St NW', 0), at('S St NW & 14th St NW', 230))).toBe(false);
  });

  it('keeps different names apart, however close', () => {
    expect(sameStation(bhf, at('Alexanderstr. (Berlin)', 20))).toBe(false);
    expect(sameStation(bhf, at('S+U Alexanderpl. (Berlin)', 20))).toBe(false);
    const damm = at('U Kurfürstendamm (Berlin)', 0);
    // "U Kurfürstendamm" starts with "U Kurfürsten", but not at the end of a word.
    expect(sameStation(damm, at('U Kurfürsten (Berlin)', 20))).toBe(false);
    expect(sameStation(damm, at('U Kurfürstenstr. (Berlin)', 20))).toBe(false);
  });
});

describe('toPosterStops', () => {
  it("merges U1's platform pairs into its 13 stations, in order", async () => {
    const { route, stops } = await sampleRoute(BVG_SAMPLE, 'U1');
    expect(stops).toHaveLength(27);
    const poster = toPosterStops(stops, route.id);
    for (const s of poster) expect(posterStopSchema.parse(s)).toEqual(s);
    expect(poster.map((s) => s.label.text)).toEqual([
      'U Uhlandstr.',
      'U Kurfürstendamm',
      'U Wittenbergplatz',
      'U Nollendorfplatz',
      'U Kurfürstenstr.',
      'U Gleisdreieck',
      'U Möckernbrücke',
      'U Hallesches Tor',
      'U Prinzenstr.',
      'U Kottbusser Tor',
      'U Görlitzer Bahnhof',
      'U Schlesisches Tor',
      'S+U Warschauer Str.',
    ]);
    expect(poster[0]).toMatchObject({
      id: stops[0]!.id,
      name: 'U Uhlandstr. (Berlin)',
      routeIds: [route.id],
      dot: null,
      label: { visible: true, offset: [0, 0], anchor: 'start' },
    });
    // The merged stop sits between its platforms.
    const [a, b] = stops.slice(0, 2).map((s) => s.position);
    expect(poster[0]!.position[0]).toBeCloseTo((a![0] + b![0]) / 2, 9);
  });

  it("merges 'X Station' and 'X Underground Station' with the shorter label", () => {
    // Live UK feeds name one station both ways, a few metres apart.
    const poster = toPosterStops(
      [
        stop('1', 'Kenton Underground Station', [-0.3171, 51.5817]),
        stop('2', 'South Kenton Underground Station', [-0.3085, 51.5701]),
        stop('3', 'South Kenton Station', [-0.3086, 51.5702]),
        stop('4', 'North Wembley Underground Station', [-0.3039, 51.5625]),
      ],
      'r',
    );
    expect(poster.map((s) => [s.id, s.label.text])).toEqual([
      ['1', 'Kenton'],
      ['2', 'South Kenton'],
      ['4', 'North Wembley'],
    ]);
  });

  it('keeps same-name stops far apart separate, and handles no stops', () => {
    const far = toPosterStops(
      [stop('1', 'Bahnhof', [13, 52]), stop('2', 'Bahnhof', [13, 52.01])],
      'r',
    );
    expect(far.map((s) => s.id)).toEqual(['1', '2']);
    expect(toPosterStops([], 'r')).toEqual([]);
  });

  it("merges a route's stops at one interchange, with the shortest label", () => {
    const eberswalder: LonLat = [13.4118, 52.5413];
    const poster = toPosterStops(
      [
        stop('1', 'U Eberswalder Str. (Berlin)', eberswalder),
        stop('2', 'U Eberswalder Str./Pappelallee (Berlin)', north(eberswalder, 137)),
        stop('3', 'Kastanienallee/Oderberger Str. (Berlin)', north(eberswalder, -40)),
      ],
      'r',
    );
    expect(poster.map((s) => [s.id, s.label.text])).toEqual([
      ['1', 'U Eberswalder Str.'],
      ['3', 'Kastanienallee/Oderberger Str.'],
    ]);
  });

  it('caps long names and labels', () => {
    const [s] = toPosterStops([stop('1', 'x'.repeat(200), [13, 52])], 'r');
    expect(s!.label.text).toHaveLength(POSTER_LIMITS.label);
  });
});

describe('mergePosterStops and removeRouteStops', () => {
  it('share interchange stations between U1 and U2', async () => {
    const u1 = await sampleRoute(BVG_SAMPLE, 'U1');
    const u2 = await sampleRoute(BVG_SAMPLE, 'U2');
    const first = toPosterStops(u1.stops, u1.route.id);
    const second = toPosterStops(u2.stops, u2.route.id);
    const merged = mergePosterStops(first, second);
    const shared = merged.filter((s) => s.routeIds.length === 2).map((s) => s.label.text);
    expect(shared).toEqual(['U Wittenbergplatz', 'U Nollendorfplatz', 'U Gleisdreieck']);
    expect(merged).toHaveLength(first.length + second.length - 3);
    // The inputs are not changed.
    expect(first.every((s) => s.routeIds.length === 1)).toBe(true);

    const back = removeRouteStops(merged, u2.route.id);
    expect(back).toEqual(first);
    expect(removeRouteStops(back, u1.route.id)).toEqual([]);
  });

  it("share U2's Alexanderplatz with bus 100's stop named after its street, 280 m away", async () => {
    const u2 = await sampleRoute(BVG_SAMPLE, 'U2');
    const bus = await sampleRoute(BVG_SAMPLE, '100');
    const u2Stops = toPosterStops(u2.stops, u2.route.id);
    const busStops = toPosterStops(bus.stops, bus.route.id);
    const alex = u2Stops.find((s) => s.name === 'S+U Alexanderplatz Bhf (Berlin)');
    const memhard = busStops.find((s) => s.name === 'S+U Alexanderplatz Bhf/Memhardstr. (Berlin)');
    if (!alex || !memhard) throw new Error('Alexanderplatz is missing from the sample');
    // Too far apart for the same-name rule, close enough for the name-prefix one.
    const apart = distanceMeters(alex.position, memhard.position);
    expect(apart).toBeGreaterThan(PLATFORM_MERGE_METERS);
    expect(apart).toBeLessThan(PREFIX_MERGE_METERS);

    const merged = mergePosterStops(u2Stops, busStops);
    expect(merged.filter((s) => s.name.includes('Alexanderplatz'))).toEqual([
      { ...alex, routeIds: [u2.route.id, bus.route.id] },
    ]);
    // A near miss: Breitscheidplatz is 264 m from Zoologischer Garten, but the names share
    // nothing, so it stays a stop of its own.
    const zoo = merged.find((s) => s.name === 'S+U Zoologischer Garten Bhf (Berlin)');
    const breitscheid = merged.find((s) => s.name === 'Breitscheidplatz (Berlin)');
    if (!zoo || !breitscheid) throw new Error('Zoologischer Garten is missing from the sample');
    expect(distanceMeters(zoo.position, breitscheid.position)).toBeLessThan(PREFIX_MERGE_METERS);
    expect(zoo.routeIds).toEqual([u2.route.id, bus.route.id]);
    expect(breitscheid.routeIds).toEqual([bus.route.id]);
  });

  it('merges "U Alexanderplatz" with "S+U Alexanderplatz Bhf", showing the fuller name', () => {
    const alex: LonLat = [13.4127, 52.521];
    const tram = toPosterStops([stop('t', 'U Alexanderplatz', alex)], 'm4');
    const ubahn = toPosterStops([stop('u', 'S+U Alexanderplatz Bhf', north(alex, 280))], 'u2');
    const fuller = {
      name: 'S+U Alexanderplatz Bhf',
      label: { ...tram[0]!.label, text: 'S+U Alexanderplatz Bhf' },
    };
    expect(mergePosterStops(tram, ubahn)).toEqual([
      { ...tram[0], ...fuller, routeIds: ['m4', 'u2'] },
    ]);
    // The other way round, the fuller name stays.
    expect(mergePosterStops(ubahn, tram)).toEqual([{ ...ubahn[0], routeIds: ['u2', 'm4'] }]);
    // A label the user renamed stays (the name still becomes the fuller one).
    const renamed = [{ ...tram[0]!, label: { ...tram[0]!.label, text: 'Alex' } }];
    expect(mergePosterStops(renamed, ubahn)).toMatchObject([
      { id: 't', name: 'S+U Alexanderplatz Bhf', label: { text: 'Alex' } },
    ]);
  });

  it('keeps them apart past PREFIX_MERGE_METERS, or with other names', () => {
    const alex: LonLat = [13.4127, 52.521];
    const tram = toPosterStops([stop('t', 'U Alexanderplatz', alex)], 'm4');
    const far = north(alex, PREFIX_MERGE_METERS + 10);
    const away = toPosterStops([stop('f', 'S+U Alexanderplatz Bhf', far)], 'u2');
    expect(mergePosterStops(tram, away).map((s) => s.name)).toEqual([
      'U Alexanderplatz',
      'S+U Alexanderplatz Bhf',
    ]);
    const other = toPosterStops([stop('o', 'S+U Jannowitzbrücke', north(alex, 50))], 'u2');
    expect(mergePosterStops(tram, other)).toHaveLength(2);
  });

  it("share U2's Alexanderplatz with tram M4's U Alexanderplatz [Tram]", async () => {
    const u2 = await sampleRoute(BVG_SAMPLE, 'U2');
    const m4 = await sampleRoute(BVG_SAMPLE, 'M4');
    const u2Stops = toPosterStops(u2.stops, u2.route.id);
    const m4Stops = toPosterStops(m4.stops, m4.route.id);
    for (const merged of [mergePosterStops(m4Stops, u2Stops), mergePosterStops(u2Stops, m4Stops)]) {
      const alex = merged.filter((s) => s.name.includes('Alexanderplatz'));
      expect(alex.map((s) => [s.name, s.label.text, s.routeIds.toSorted()])).toEqual([
        [
          'S+U Alexanderplatz Bhf (Berlin)',
          'S+U Alexanderplatz Bhf',
          [u2.route.id, m4.route.id].toSorted(),
        ],
      ]);
    }
  });

  it('merges the same id, adds nothing twice, and stops at the cap', () => {
    const one = toPosterStops([stop('a', 'A', [13, 52])], 'r1');
    const again = toPosterStops([stop('a', 'A elsewhere', [14, 53])], 'r2');
    expect(mergePosterStops(one, again)).toEqual([{ ...one[0], routeIds: ['r1', 'r2'] }]);
    expect(mergePosterStops(one, one)).toEqual(one);

    const full: PosterStop[] = Array.from({ length: POSTER_LIMITS.stops }, (_, i) => ({
      ...one[0]!,
      id: `s${i}`,
      name: `S${i}`,
      position: [i / 1000, 0],
    }));
    expect(mergePosterStops(full, toPosterStops([stop('new', 'New', [50, 50])], 'r'))).toHaveLength(
      POSTER_LIMITS.stops,
    );
  });
});

describe('offLineStopIds', () => {
  // Drawn west to east along latitude 52.5, about 2.7 km.
  const route = lineRoute([
    [13.4, 52.5],
    [13.44, 52.5],
  ]);

  it('lists the stations none of whose platforms is within OFF_LINE_METERS of the line', () => {
    const stops = [
      stop('on', 'On the line', north([13.405, 52.5], 20)),
      // A platform pair: one beside the line, one across a wide street. On the line.
      stop('pair-a', 'Pair', north([13.42, 52.5], 30)),
      stop('pair-b', 'Pair', north([13.42, 52.5], -(OFF_LINE_METERS + 40))),
      // Both platforms just farther than OFF_LINE_METERS: off.
      stop('far-a', 'Far', north([13.43, 52.5], OFF_LINE_METERS + 10)),
      stop('far-b', 'Far', north([13.4301, 52.5], -(OFF_LINE_METERS + 10))),
      // A branch 500 m north.
      stop('branch', 'Branch', north([13.435, 52.5], 500)),
    ];
    expect(toPosterStops(stops, route.id).map((s) => s.id)).toEqual([
      'on',
      'pair-a',
      'far-a',
      'branch',
    ]);
    expect(offLineStopIds(route, stops)).toEqual(['far-a', 'branch']);
  });

  it('measures from the longest line, the one the poster draws', () => {
    const short: LonLat[] = [
      [13.4, 52.6],
      [13.41, 52.6],
    ];
    const long: LonLat[] = [
      [13.4, 52.5],
      [13.44, 52.5],
    ];
    const stops = [stop('a', 'A', [13.405, 52.6]), stop('b', 'B', [13.405, 52.5])];
    expect(offLineStopIds(lineRoute(short, long), stops)).toEqual(['a']);
  });

  it('flags nothing for no stops or a route without a line', () => {
    expect(offLineStopIds(route, [])).toEqual([]);
    expect(offLineStopIds(lineRoute(), [stop('a', 'A', [13.405, 52.6])])).toEqual([]);
  });

  it('finds no U-Bahn stop off its line, and the branch and depot stops of tram M1', async () => {
    for (const name of ['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7', 'U8']) {
      // oxlint-disable-next-line no-await-in-loop -- one line after the other is fine here
      const { route: r, geometry, stops } = await sampleRoute(BVG_SAMPLE, name);
      expect(offLineStopIds(toPosterRoute(r, geometry, '#000000'), stops)).toEqual([]);
    }
    const m1 = await sampleRoute(BVG_SAMPLE, 'M1');
    const posterStops = toPosterStops(m1.stops, m1.route.id);
    const off = offLineStopIds(toPosterRoute(m1.route, m1.geometry, '#000000'), m1.stops);
    // Poster stop ids, in route order.
    expect(posterStops.map((s) => s.id).filter((id) => off.includes(id))).toEqual(off);
    const offLabels = posterStops.filter((s) => off.includes(s.id)).map((s) => s.label.text);
    const onLabels = posterStops.filter((s) => !off.includes(s.id)).map((s) => s.label.text);
    // M1 forks in the north (Schillerstr. is the end of the branch not drawn); its depot runs
    // reach Weißensee.
    expect(offLabels).toEqual(expect.arrayContaining(['Schillerstr.', 'Betriebshof Weißensee']));
    expect(onLabels).toEqual(expect.arrayContaining(['Am Kupfergraben', 'U Eberswalder Str.']));
  });
});

describe('a poster built from sample data', () => {
  it('passes the poster schema', async () => {
    const network = await samples.getNetwork(BVG_SAMPLE);
    const picked: { route: RouteSummary; color: string }[] = [];
    let poster = createPoster({ id: 'test', basemap: PLAIN_BASEMAP });
    poster = { ...poster, networks: [toPosterNetwork(network)] };
    for (const name of ['U1', 'M10', '100']) {
      // oxlint-disable-next-line no-await-in-loop -- each route's color depends on the ones before
      const { route, geometry, stops } = await sampleRoute(BVG_SAMPLE, name);
      const color = pickRouteColor(
        route,
        poster.routes.map((r) => r.color),
      );
      picked.push({ route, color });
      poster = {
        ...poster,
        routes: [...poster.routes, toPosterRoute(route, geometry, color)],
        stops: mergePosterStops(poster.stops, toPosterStops(stops, route.id)),
      };
    }
    const parsed = parsePoster(poster);
    expect(parsed.ok).toBe(true);
    expect(new Set(picked.map((p) => p.color)).size).toBe(3);
  });
});
