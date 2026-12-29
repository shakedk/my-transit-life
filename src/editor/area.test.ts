import { describe, expect, it } from 'vitest';
import { createPoster, type PosterView } from '@/domain/poster';
import { areaMoved, placeLabel, posterArea, sameArea, SEARCH_SPAN_DEG, searchBbox } from './area';

const view: PosterView = { center: [13.4, 52.5], zoom: 11, bearing: 0 };

describe('the search area', () => {
  it('is the box the poster map shows', () => {
    const poster = createPoster({ id: 'p1', now: new Date('2026-12-30T00:00:00Z') });
    const [west, south, east, north] = posterArea({ ...poster, view });
    expect(west).toBeLessThan(13.4);
    expect(east).toBeGreaterThan(13.4);
    expect(south).toBeLessThan(52.5);
    expect(north).toBeGreaterThan(52.5);
    // A3 portrait: taller than wide on the ground.
    const metersWide = (east - west) * 111_320 * Math.cos((52.5 * Math.PI) / 180);
    const metersTall = (north - south) * 111_320;
    expect(metersTall).toBeGreaterThan(metersWide);
    // Zoomed out: a smaller box.
    const [w2, , e2] = posterArea({ ...poster, view: { ...view, zoom: 10 } });
    expect(e2 - w2).toBeCloseTo((east - west) * 2, 5);
  });

  it('cuts a map zoomed far out to its middle, within what /api/area takes', () => {
    const [west, south, east, north] = searchBbox([10, 50, 16, 54]);
    expect(east - west).toBeCloseTo(SEARCH_SPAN_DEG);
    expect(north - south).toBeCloseTo(SEARCH_SPAN_DEG);
    expect((west + east) / 2).toBeCloseTo(13);
    expect((south + north) / 2).toBeCloseTo(52);
    expect(searchBbox([13.3, 52.4, 13.5, 52.6])).toEqual([13.3, 52.4, 13.5, 52.6]);
    expect(searchBbox([179.5, 84.5, 181, 86])[2]).toBeLessThanOrEqual(180);
    expect(searchBbox([179.5, 84.5, 181, 86])[3]).toBeLessThanOrEqual(85);
  });

  it('compares boxes by their 0.01° grid cells', () => {
    expect(sameArea([13.301, 52.401, 13.499, 52.599], [13.302, 52.402, 13.498, 52.598])).toBe(true);
    expect(sameArea([13.3, 52.4, 13.5, 52.6], [13.4, 52.4, 13.6, 52.6])).toBe(false);
  });
});

describe('"Search this area"', () => {
  it('shows once the map moved since the last search, not before', () => {
    const area = { posterId: 'p1', place: null, bbox: null, view };
    expect(areaMoved(null, view)).toBe(false);
    expect(areaMoved(area, view)).toBe(false);
    expect(areaMoved(area, { ...view, center: [13.41, 52.5] })).toBe(true);
    expect(areaMoved(area, { ...view, zoom: 11.5 })).toBe(true);
  });
});

describe('placeLabel', () => {
  it('names the place and its city', () => {
    expect(placeLabel({ name: 'Kreuzberg', detail: 'Neighbourhood · Berlin, Germany' })).toBe(
      'Kreuzberg, Berlin',
    );
    expect(placeLabel({ name: 'Berlin', detail: 'City · Germany' })).toBe('Berlin, Germany');
    expect(placeLabel({ name: 'Berlin', detail: 'City · Berlin, Germany' })).toBe('Berlin');
    expect(placeLabel({ name: 'Somewhere', detail: 'Town' })).toBe('Somewhere');
  });
});
