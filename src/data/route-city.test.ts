import { describe, expect, it } from 'vitest';
import type { RouteSummary } from '@/domain/network';
import { routeEnds, withRouteEnds } from './route-city';

describe('routeEnds', () => {
  it('reads one city when both ends are in it (Dan)', () => {
    expect(routeEnds('אזור התעשייה-בני ברק<->אהרונוביץ/השלושה-בני ברק-10')).toEqual({
      city: 'בני ברק',
      endpoints: 'אזור התעשייה ↔ אהרונוביץ/השלושה',
    });
  });

  it('reads two cities, origin first', () => {
    expect(routeEnds('מסוף משה ארנס/רציפים-פתח תקוה<->ת.רק"ל הקוממיות/דרך בגין-בת ים-10')).toEqual({
      city: 'פתח תקוה → בת ים',
      endpoints: 'מסוף משה ארנס/רציפים ↔ ת.רק"ל הקוממיות/דרך בגין',
    });
  });

  it('keeps hyphens inside stop names: the city is after the last one', () => {
    expect(routeEnds('ת. מרכזית חוף הכרמל-קומה 1-חיפה<->בית ספר אורט-בראודה-כרמיאל-2#')).toBeNull();
    expect(routeEnds('ת. מרכזית חוף הכרמל-קומה 1-חיפה<->בית ספר אורט-בראודה-כרמיאל-21')).toEqual({
      city: 'חיפה → כרמיאל',
      endpoints: 'ת. מרכזית חוף הכרמל-קומה 1 ↔ בית ספר אורט-בראודה',
    });
  });

  it('finds nothing in other names (BVG)', () => {
    for (const name of ['U2', 'S+U Hauptbahnhof <> Warschauer Str.', 'Pankow - Ruhleben']) {
      expect(routeEnds(name)).toBeNull();
    }
  });

  it('finds nothing in empty or odd names', () => {
    for (const name of [
      '',
      '<->',
      '-<->-1',
      'a<->b-1', // no city on the origin side
      'a-b<->c-d', // no direction code
      'a-b<->c-d-', // an empty direction code
      'a-b<->c-d-1x',
      'a-<->c-d-1', // an empty city
      '-b<->c-d-1', // an empty stop
      'a-b<->-1', // nothing before the direction code
      'a-b<->c-d-1<->e-f-2', // three ends
      'a-b <-> c-d-1 extra',
    ]) {
      expect([name, routeEnds(name)]).toEqual([name, null]);
    }
  });

  it('trims the pieces around hyphens and the arrow', () => {
    expect(routeEnds(' a - b <-> c - d - 1 ')).toEqual({ city: 'b → d', endpoints: 'a ↔ c' });
  });
});

describe('withRouteEnds', () => {
  const route: RouteSummary = {
    id: '1',
    onestopId: null,
    networkId: 'o-sv8y-דן',
    shortName: '1',
    longName: 'אזור התעשייה-בני ברק<->אהרונוביץ/השלושה-בני ברק-10',
    mode: 'bus',
    color: null,
    textColor: null,
  };

  it('adds the city and end stops, and nothing for other names', () => {
    expect(withRouteEnds(route)).toEqual({
      ...route,
      city: 'בני ברק',
      endpoints: 'אזור התעשייה ↔ אהרונוביץ/השלושה',
    });
    const u2 = { ...route, longName: '', shortName: 'U2' };
    expect(withRouteEnds(u2)).toEqual(u2);
    expect('city' in withRouteEnds(u2)).toBe(false);
  });
});
