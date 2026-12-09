import { describe, expect, it } from 'vitest';
import {
  autoBadgeText,
  badgeName,
  formatCoordinate,
  lineBadgeText,
  posterAttribution,
  posterFacts,
} from './content';
import { TINY_ROUTES, tinyPoster } from './test-poster';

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

describe('posterAttribution', () => {
  it('joins the data credit and the map credit', () => {
    expect(posterAttribution(tinyPoster(), 'OSM')).toBe('Data: test feed · Map: OSM');
  });

  it('names the source of a network with no required credit, and is empty with no network', () => {
    const live = tinyPoster({
      network: { source: 'transitland', id: 'o-u33d-bvg', name: 'BVG', attribution: null },
    });
    expect(posterAttribution(live, null)).toBe('Transit data: BVG, via Transitland');
    expect(posterAttribution(tinyPoster({ network: null }), null)).toBe('');
  });
});
