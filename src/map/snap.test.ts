import { describe, expect, it } from 'vitest';
import { toLocal } from './geo-math';
import { snapStops, type LaneLine } from './snap';

// Two lanes 20 m apart running east, as braid would shift two routes on one street.
const north = 52.52 + 10 / 111320;
const south = 52.52 - 10 / 111320;
const LINES: LaneLine[] = [
  {
    id: 'a',
    coordinates: [
      [13.38, north],
      [13.4, north],
    ],
  },
  {
    id: 'b',
    coordinates: [
      [13.38, south],
      [13.4, south],
    ],
  },
];

describe('snapStops', () => {
  it('leaves a stop alone when no line is near', () => {
    const [far] = snapStops(LINES, [{ id: 's', position: [13.5, 52.6], routeIds: ['a'] }], 100);
    expect(far).toEqual({ stopId: 's', lanes: [], center: [13.5, 52.6], tangent: null });
  });

  it('leaves a stop alone when there are no lines at all', () => {
    const [stop] = snapStops([], [{ id: 's', position: [13.39, 52.52], routeIds: ['a'] }], 100);
    expect(stop?.lanes).toEqual([]);
  });

  it('puts a one-route stop on its lane', () => {
    const [stop] = snapStops(LINES, [{ id: 's', position: [13.39, 52.52], routeIds: ['b'] }], 100);
    expect(stop?.lanes.map((l) => l.routeId)).toEqual(['b']);
    expect(stop?.center[1]).toBeCloseTo(south, 9);
    expect(stop?.tangent?.[0]).toBeCloseTo(1);
  });

  it('puts an interchange between its outermost lanes, ordered across the bundle', () => {
    const [stop] = snapStops(
      LINES,
      [{ id: 's', position: [13.39, 52.52], routeIds: ['a', 'b', 'a'] }],
      100,
    );
    // Travelling east, left is north: lanes go from the right-hand (south) one to the left one.
    expect(stop?.lanes.map((l) => l.routeId)).toEqual(['b', 'a']);
    expect(stop?.center[1]).toBeCloseTo(52.52, 6);
    expect(stop?.center[0]).toBeCloseTo(13.39, 6);
  });

  it('snaps a stop whose routes are not drawn to the nearest drawn line', () => {
    const [stop] = snapStops(
      LINES,
      [{ id: 's', position: [13.39, north + 0.00002], routeIds: ['gone'] }],
      100,
    );
    expect(stop?.lanes.map((l) => l.routeId)).toEqual(['a']);
  });

  it('ignores lanes farther than maxDistance', () => {
    const [stop] = snapStops(
      LINES,
      [{ id: 's', position: [13.39, 52.52 + 200 / 111320], routeIds: ['a', 'b'] }],
      50,
    );
    expect(stop?.lanes).toEqual([]);
    const d = toLocal([13.39, 52.52], stop?.center ?? [0, 0]);
    expect(d[1]).toBeCloseTo(200, -1);
  });
});
