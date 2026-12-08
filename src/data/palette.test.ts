import { describe, expect, it } from 'vitest';
import type { RouteSummary } from '@/domain/network';
import {
  contrastRatio,
  paletteColor,
  pickRouteColor,
  readableTextColor,
  relativeLuminance,
  ROUTE_PALETTE,
  routeBadgeColors,
} from './palette';

function route(color: string | null, textColor: string | null = null): RouteSummary {
  return {
    id: '1',
    onestopId: null,
    networkId: 'o-u33d-x',
    shortName: 'M10',
    longName: '',
    mode: 'tram',
    color,
    textColor,
  };
}

describe('contrast', () => {
  it('matches the WCAG endpoints', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 6);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 6);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 6);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });

  it('picks white on dark colors and dark text on light ones', () => {
    expect(readableTextColor('#1B365D')).toBe('#FFFFFF');
    expect(readableTextColor('#F2C500')).toBe('#1D1D1B');
    expect(readableTextColor('#F0D722')).toBe('#1D1D1B'); // U4 yellow
  });
});

describe('ROUTE_PALETTE', () => {
  it('has distinct colors, each with readable badge text (at least 4.5:1)', () => {
    expect(new Set(ROUTE_PALETTE).size).toBe(ROUTE_PALETTE.length);
    for (const color of ROUTE_PALETTE) {
      expect(contrastRatio(color, readableTextColor(color))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('wraps around, for negative and fractional indexes too', () => {
    expect(paletteColor(0)).toBe(ROUTE_PALETTE[0]);
    expect(paletteColor(ROUTE_PALETTE.length)).toBe(ROUTE_PALETTE[0]);
    expect(paletteColor(-1)).toBe(ROUTE_PALETTE.at(-1));
    expect(paletteColor(1.7)).toBe(ROUTE_PALETTE[1]);
  });
});

describe('pickRouteColor', () => {
  it("keeps the feed's color", () => {
    expect(pickRouteColor(route('#7DAD4C'), [])).toBe('#7DAD4C');
  });

  it('takes the first palette color not used yet (any case)', () => {
    expect(pickRouteColor(route(null), [])).toBe(ROUTE_PALETTE[0]);
    expect(pickRouteColor(route(null), [ROUTE_PALETTE[0]!.toLowerCase(), '#123456'])).toBe(
      ROUTE_PALETTE[1],
    );
  });

  it('starts over when every palette color is taken', () => {
    const taken = [...ROUTE_PALETTE, '#000000'];
    expect(pickRouteColor(route(null), taken)).toBe(paletteColor(taken.length));
  });
});

describe('routeBadgeColors', () => {
  it("uses the feed's colors when its text is readable", () => {
    expect(routeBadgeColors(route('#224F86', '#FFFFFF'), 3)).toEqual({
      background: '#224F86',
      text: '#FFFFFF',
    });
  });

  it('replaces unreadable or missing feed text, and fills missing colors from the palette', () => {
    expect(routeBadgeColors(route('#F0D722', '#FFFFFF'), 0).text).toBe('#1D1D1B');
    expect(routeBadgeColors(route('#224F86'), 0).text).toBe('#FFFFFF');
    expect(routeBadgeColors(route(null, '#000000'), 2)).toEqual({
      background: ROUTE_PALETTE[2],
      text: readableTextColor(ROUTE_PALETTE[2]!),
    });
  });
});
