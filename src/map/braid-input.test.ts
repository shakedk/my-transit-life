import { describe, expect, it } from 'vitest';
import type { PosterRoute } from '@/domain/poster';
import { TINY_ROUTES } from '@/poster/test-poster';
import { braidProblem, braidRoutesFor, routeLine, toBraidRoutes } from './braid-input';

const route = (id: string, coordinates: [number, number][][]): PosterRoute => ({
  id,
  networkId: 'o-u33d-test',
  onestopId: null,
  shortName: id,
  name: '',
  mode: 'bus',
  color: '#000000',
  geometry: { type: 'MultiLineString', coordinates },
});

describe('routeLine', () => {
  it('is null when no part has two distinct points', () => {
    expect(
      routeLine(
        route('x', [
          [
            [13, 52],
            [13, 52],
          ],
        ]),
      ),
    ).toBeNull();
  });

  it('takes the longest part and drops repeated points', () => {
    const line = routeLine(
      route('x', [
        [
          [13, 52],
          [13.001, 52],
        ],
        [
          [13, 52],
          [13, 52],
          [13.1, 52],
          [13.2, 52],
        ],
      ]),
    );
    expect(line).toEqual([
      [13, 52],
      [13.1, 52],
      [13.2, 52],
    ]);
  });
});

describe('toBraidRoutes', () => {
  it('makes one feature per usable route, keyed by the route id, with its color', () => {
    const input = toBraidRoutes([
      ...TINY_ROUTES,
      route('empty', [
        [
          [1, 1],
          [1, 1],
        ],
      ]),
    ]);
    expect(input.features.map((f) => f.id)).toEqual(['r-a', 'r-b']);
    expect(input.features[0]?.properties).toEqual({ color: '#d7263d' });
    expect(input.features[0]?.geometry.coordinates).toHaveLength(4);
  });

  it('returns the same object for the same geometry, even after a color change', () => {
    const first = braidRoutesFor(TINY_ROUTES);
    expect(braidRoutesFor([...TINY_ROUTES])).toBe(first);
    const recolored = TINY_ROUTES.map((r) => ({ ...r, color: '#000000' }));
    expect(braidRoutesFor(recolored)).toBe(first);
    const moved = TINY_ROUTES.map((r) => ({ ...r, geometry: { ...r.geometry } }));
    expect(braidRoutesFor(moved)).not.toBe(first);
  });
});

describe('braidProblem', () => {
  it('accepts a city network', () => {
    expect(braidProblem(toBraidRoutes(TINY_ROUTES))).toBeNull();
  });

  it('refuses too many routes', () => {
    const many = Array.from({ length: 71 }, (_, i) =>
      route(`r${i}`, [
        [
          [13, 52 + i * 0.001],
          [13.01, 52 + i * 0.001],
        ],
      ]),
    );
    expect(braidProblem(toBraidRoutes(many))).toMatch(/70 routes/);
  });

  it('refuses routes spread over more than 200 km', () => {
    const wide = [
      route('a', [
        [
          [10, 52],
          [10.1, 52],
        ],
      ]),
      route('b', [
        [
          [14, 52],
          [14.1, 52],
        ],
      ]),
    ];
    expect(braidProblem(toBraidRoutes(wide))).toMatch(/200 km/);
  });

  it('refuses a route across the antimeridian', () => {
    const crossing = [
      route('a', [
        [
          [179.9, 0],
          [-179.9, 0],
        ],
      ]),
    ];
    expect(braidProblem(toBraidRoutes(crossing))).toMatch(/antimeridian/);
  });
});
