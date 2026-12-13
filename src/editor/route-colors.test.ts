import { describe, expect, it } from 'vitest';
import { ROUTE_PALETTE } from '@/data/palette';
import type { RouteSummary } from '@/domain/network';
import { fixturePosterRoute } from './testing/fixtures';
import {
  autoRouteColor,
  colorDistance,
  listBadgeColors,
  MIN_ROUTE_COLOR_DISTANCE,
} from './route-colors';

const route = (color: string | null, textColor: string | null = null): RouteSummary => ({
  id: 'r',
  onestopId: null,
  networkId: 'o-u33d-testtransit~sample',
  shortName: 'M1',
  longName: '',
  mode: 'tram',
  color,
  textColor,
});

describe('route colors', () => {
  it('measures color differences', () => {
    expect(colorDistance('#ffffff', '#ffffff')).toBe(0);
    expect(colorDistance('#000000', '#ffffff')).toBeCloseTo(100, 0);
    // BVG's U2 red and the palette's red look alike; red and blue don't.
    expect(colorDistance('#DA421E', '#E4002B')).toBeLessThan(MIN_ROUTE_COLOR_DISTANCE);
    expect(colorDistance('#E4002B', '#0072CE')).toBeGreaterThan(MIN_ROUTE_COLOR_DISTANCE);
  });

  it('keeps a feed color, and picks a palette color unlike the ones on the poster', () => {
    expect(autoRouteColor(route('#123456'), [])).toBe('#123456');
    expect(autoRouteColor(route(null), [])).toBe(ROUTE_PALETTE[0]);
    // Beside U2's own red, the auto color is not the palette red.
    const picked = autoRouteColor(route(null), ['#da421e']);
    expect(picked).not.toBe('#E4002B');
    expect(colorDistance(picked, '#DA421E')).toBeGreaterThanOrEqual(MIN_ROUTE_COLOR_DISTANCE);
    // Every palette color taken: still a color (the palette again).
    expect(ROUTE_PALETTE).toContain(autoRouteColor(route(null), [...ROUTE_PALETTE]));
    // Nothing distinct left but one untaken color: that one.
    const allButLast = ROUTE_PALETTE.slice(0, -1);
    expect(autoRouteColor(route(null), allButLast)).toBe(ROUTE_PALETTE.at(-1));
  });

  it('shows the poster’s color in the list, the feed’s otherwise, and none before a pick', () => {
    const onPoster = fixturePosterRoute(0, '#7b3f98');
    expect(listBadgeColors(route(null), { ...onPoster, color: '#7b3f98' })?.background).toBe(
      '#7b3f98',
    );
    expect(listBadgeColors(route('#FFD800', '#000000'), undefined)).toEqual({
      background: '#FFD800',
      text: '#000000',
    });
    expect(listBadgeColors(route(null), undefined)).toBeNull();
  });
});
