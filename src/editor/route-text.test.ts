import { describe, expect, it } from 'vitest';
import type { RouteSummary } from '@/domain/network';
import { offLineStopIdsOf, routeCity, routeMatches, routeTitle, titleIsMode } from './route-text';

const summary = (overrides: Partial<RouteSummary> = {}): RouteSummary => ({
  id: '1001',
  onestopId: null,
  networkId: 'o-sv8-dan',
  shortName: '66',
  longName: 'ת. רכבת בני ברק-בני ברק<->מסוף רידינג-תל אביב יפו-11',
  mode: 'bus',
  color: null,
  textColor: null,
  ...overrides,
});

/** A summary as the data layer lists Israeli routes (`ListedRoute`). */
const israeli = {
  ...summary(),
  city: 'בני ברק → תל אביב יפו',
  endpoints: 'ת. רכבת בני ברק ↔ מסוף רידינג',
};

describe('the Routes step’s route text', () => {
  it('shows the cleaned endpoints and the city when the data layer has them', () => {
    expect(routeTitle(israeli)).toBe('ת. רכבת בני ברק ↔ מסוף רידינג');
    expect(routeCity(israeli)).toBe('בני ברק → תל אביב יפו');
    expect(titleIsMode(israeli)).toBe(false);
  });

  it('shows a summary without them as before', () => {
    const plain = summary({ longName: 'S+U Hauptbahnhof <> Warschauer Str.' });
    expect(routeTitle(plain)).toBe('S+U Hauptbahnhof <> Warschauer Str.');
    expect(routeCity(plain)).toBeNull();
    const bare = summary({ longName: '', shortName: '100' });
    expect(routeTitle(bare)).toBe('Bus 100');
    expect(titleIsMode(bare)).toBe(true);
  });

  it('ignores empty or odd fields', () => {
    for (const odd of ['', '   ', 42, null, ['x']]) {
      const route = { ...summary(), city: odd, endpoints: odd };
      expect(routeCity(route)).toBeNull();
      expect(routeTitle(route)).toBe(summary().longName);
    }
  });

  it('filters by number, names and city', () => {
    expect(routeMatches(israeli, '66')).toBe(true);
    expect(routeMatches(israeli, 'רידינג')).toBe(true);
    expect(routeMatches(israeli, 'תל אביב')).toBe(true);
    expect(routeMatches(israeli, 'ירושלים')).toBe(false);
    const latin = { ...summary(), city: 'Petah Tikva' };
    expect(routeMatches(latin, 'petah')).toBe(true);
    expect(routeMatches(summary(), '')).toBe(true);
  });

  it('reads the data layer’s off-line stop ids defensively', () => {
    expect(offLineStopIdsOf({})).toEqual([]);
    expect(offLineStopIdsOf({ offLineStopIds: ['a', 'b'] })).toEqual(['a', 'b']);
    expect(offLineStopIdsOf({ offLineStopIds: ['a', 7, null] })).toEqual(['a']);
    expect(offLineStopIdsOf({ offLineStopIds: 'a' })).toEqual([]);
  });
});
