import { TRANSITLAND_CREDIT } from '@/domain/network';
import { describe, expect, it } from 'vitest';
import type { PosterNetwork } from '@/domain/poster';
import {
  autoBadgeText,
  badgeName,
  creditedNetworks,
  formatCoordinate,
  lineBadgeText,
  networkCredit,
  posterAttribution,
  posterFacts,
} from './content';
import { TINY_NETWORK, TINY_ROUTES, tinyPoster } from './test-poster';

const named = (n: string) => ({ ...TINY_ROUTES[0]!, id: n, shortName: n });

describe('lineBadgeText', () => {
  it('is empty without routes, the name for one route', () => {
    expect(lineBadgeText(tinyPoster({ routes: [] }))).toBe('');
    expect(lineBadgeText(tinyPoster({ routes: TINY_ROUTES.slice(0, 1) }))).toBe('A1');
  });

  it('uses the shared letter of numbered lines, else the count', () => {
    expect(lineBadgeText(tinyPoster({ routes: [named('U1'), named('U8')] }))).toBe('U');
    expect(lineBadgeText(tinyPoster({ routes: [named('M1'), named('U8')] }))).toBe('2');
    expect(lineBadgeText(tinyPoster({ routes: [named('Circle'), named('District')] }))).toBe('2');
  });

  it('shortens long names instead of cutting them', () => {
    expect(badgeName('U2')).toBe('U2');
    expect(badgeName('Central')).toBe('Central');
    expect(badgeName('Bakerloo')).toBe('BAK');
    expect(badgeName('Hammersmith & City')).toBe('H&C');
    expect(badgeName('Elizabeth line')).toBe('ELI');
    expect(badgeName('Waterloo & City line')).toBe('W&C');
  });
});

describe('the badge text the user wrote', () => {
  it('replaces the automatic text; blank means automatic', () => {
    const poster = tinyPoster({ routes: [named('U1'), named('U8')] });
    const own = (badgeText: string) => ({ ...poster, text: { ...poster.text, badgeText } });
    expect(lineBadgeText(own('S41'))).toBe('S41');
    expect(lineBadgeText(own('  M10 '))).toBe('M10');
    expect(lineBadgeText(own(''))).toBe('U');
    expect(lineBadgeText(own('   '))).toBe('U');
    expect(autoBadgeText(own('S41'))).toBe('U');
  });
});

describe('posterFacts', () => {
  it('counts lines and stations and gives the coordinates', () => {
    const facts = posterFacts(tinyPoster());
    expect(facts).toBe('2 lines · 3 stations · 52.5200° N  13.3950° E');
  });

  it('leaves hidden stops out of the count', () => {
    const poster = tinyPoster();
    const [first, ...rest] = poster.stops;
    if (!first) throw new Error('no stops');
    const hidden = { ...first, visible: false };
    expect(posterFacts({ ...poster, stops: [hidden, ...rest] })).toContain('2 stations');
    // A stop drawn without a dot (its label only) is still on the poster.
    const labelOnly = {
      ...first,
      dot: { shape: 'none' as const, size: 10, fill: null, stroke: null },
    };
    expect(posterFacts({ ...poster, stops: [labelOnly, ...rest] })).toContain('3 stations');
  });

  it('says stops for buses and handles the southern and western hemispheres', () => {
    const bus = tinyPoster({
      routes: [
        { ...TINY_ROUTES[0]!, mode: 'bus' },
        { ...TINY_ROUTES[1]!, mode: 'bus' },
      ],
      view: { center: [-58.38, -34.6], zoom: 12, bearing: 0 },
    });
    expect(posterFacts(bus)).toContain('3 stops');
    expect(formatCoordinate(-34.6, 'N', 'S')).toBe('34.6000° S');
  });

  it('gives only coordinates for an empty poster', () => {
    expect(posterFacts(tinyPoster({ routes: [], stops: [] }))).toMatch(/^52\.5200°/);
  });
});

/** A network named `name` with the credit `attribution`. */
const credit = (attribution: string | null, name = 'Net'): PosterNetwork => ({
  source: 'transitland',
  id: `o-u33d-${name.toLowerCase()}`,
  name,
  attribution,
});

/** A tiny route `id` of `network`. */
const routeOf = (network: PosterNetwork, id: string) => ({
  ...TINY_ROUTES[0]!,
  id,
  networkId: network.id,
});

describe('networkCredit', () => {
  const bvg = credit('Data: DELFI, CC BY 4.0', 'BVG');
  const sbahn = credit('Data: DELFI, CC BY 4.0', 'SBahn');
  const vbb = credit(null, 'VBB');

  it('is empty with no networks', () => {
    expect(networkCredit(tinyPoster({ networks: [], routes: [] }))).toBe('');
    expect(creditedNetworks(tinyPoster({ networks: [], routes: [] }))).toEqual([]);
  });

  it('gives the one network’s credit, or names it when it needs none', () => {
    expect(networkCredit(tinyPoster())).toBe('Data: test feed');
    expect(networkCredit(tinyPoster({ networks: [vbb], routes: [routeOf(vbb, 'v')] }))).toBe(
      'Transit data: VBB, via Transitland',
    );
    expect(networkCredit(tinyPoster({ networks: [credit('  ', 'Blank')], routes: [] }))).toBe(
      'Transit data: Blank, via Transitland',
    );
  });

  it('joins two networks’ credits and says the same text once', () => {
    const two = tinyPoster({
      networks: [bvg, vbb],
      routes: [routeOf(bvg, 'u'), routeOf(vbb, 'v')],
    });
    expect(networkCredit(two)).toBe('Data: DELFI, CC BY 4.0 · Transit data: VBB, via Transitland');
    const same = tinyPoster({
      networks: [bvg, sbahn],
      routes: [routeOf(bvg, 'u'), routeOf(sbahn, 's')],
    });
    expect(networkCredit(same)).toBe('Data: DELFI, CC BY 4.0');
  });

  it('says the Transitland credit once, at the end', () => {
    const u = credit(`Data: DELFI, CC BY 4.0. ${TRANSITLAND_CREDIT}`, 'BVG');
    const s = credit(`Data: S-Bahn feed, CC BY 4.0. ${TRANSITLAND_CREDIT}`, 'SBahn');
    const both = tinyPoster({ networks: [u, s], routes: [routeOf(u, 'u'), routeOf(s, 's')] });
    expect(networkCredit(both)).toBe(
      `Data: DELFI, CC BY 4.0. · Data: S-Bahn feed, CC BY 4.0. ${TRANSITLAND_CREDIT}`,
    );
    const one = tinyPoster({ networks: [u], routes: [routeOf(u, 'u')] });
    // One network: the same text as its own credit.
    expect(networkCredit(one)).toBe(`Data: DELFI, CC BY 4.0. ${TRANSITLAND_CREDIT}`);
  });

  it('credits only the networks with routes on the poster', () => {
    const three = tinyPoster({
      networks: [bvg, sbahn, vbb],
      routes: [routeOf(vbb, 'v'), routeOf(sbahn, 's')],
    });
    expect(creditedNetworks(three)).toEqual([sbahn, vbb]);
    expect(networkCredit(three)).toBe(
      'Data: DELFI, CC BY 4.0 · Transit data: VBB, via Transitland',
    );
    const one = tinyPoster({ networks: [bvg, sbahn, vbb], routes: [routeOf(vbb, 'v')] });
    expect(networkCredit(one)).toBe('Transit data: VBB, via Transitland');
  });

  it('credits every network while the poster has no routes', () => {
    const picked = tinyPoster({ networks: [bvg, sbahn, vbb], routes: [], stops: [] });
    expect(creditedNetworks(picked)).toEqual([bvg, sbahn, vbb]);
    expect(networkCredit(picked)).toBe(
      'Data: DELFI, CC BY 4.0 · Transit data: VBB, via Transitland',
    );
  });
});

describe('posterAttribution', () => {
  it('joins the data credit and the map credit', () => {
    expect(posterAttribution(tinyPoster(), 'OSM')).toBe('Data: test feed · Map: OSM');
  });

  it('names the source of a network with no required credit, and is empty with no network', () => {
    const network = { ...TINY_NETWORK, source: 'transitland' as const, attribution: null };
    expect(posterAttribution(tinyPoster({ networks: [network] }), null)).toBe(
      'Transit data: BVG, via Transitland',
    );
    expect(posterAttribution(tinyPoster({ networks: [], routes: [] }), null)).toBe('');
    expect(posterAttribution(tinyPoster({ networks: [], routes: [] }), 'OSM')).toBe('Map: OSM');
  });
});
