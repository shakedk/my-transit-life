import { describe, expect, it } from 'vitest';
import { MAX_LINES_PER_GEOMETRY, MAX_POINTS_PER_LINE, type LonLat } from '@/domain/geo';
import {
  cleanLine,
  decimate,
  distanceMeters,
  lineLengthMeters,
  lineProjector,
  sanitizeLines,
  sortAlongLine,
  toLonLat,
  toMultiLineString,
} from './geo';

describe('toLonLat', () => {
  it('rejects null, short arrays, strings, NaN, Infinity and out-of-range values', () => {
    for (const bad of [
      null,
      undefined,
      [],
      [1],
      ['13', '52'],
      [Number.NaN, 1],
      [1, Number.POSITIVE_INFINITY],
      [181, 0],
      [0, -91],
      { 0: 1, 1: 2 },
    ]) {
      expect(toLonLat(bad)).toBeNull();
    }
  });

  it('keeps the first two numbers (3-D positions lose their height)', () => {
    expect(toLonLat([13.4, 52.5])).toEqual([13.4, 52.5]);
    expect(toLonLat([13.4, 52.5, 0])).toEqual([13.4, 52.5]);
    expect(toLonLat([-180, 90])).toEqual([-180, 90]);
  });
});

describe('distanceMeters and lineLengthMeters', () => {
  it('measure about 111 km per degree of latitude', () => {
    expect(distanceMeters([0, 0], [0, 1])).toBeCloseTo(111_195, -1);
    expect(distanceMeters([13, 52], [13, 52])).toBe(0);
  });

  it('measure Alexanderplatz to Zoo at about 6.5 km', () => {
    const d = distanceMeters([13.4115, 52.5219], [13.3328, 52.5069]);
    expect(d).toBeGreaterThan(5_000);
    expect(d).toBeLessThan(6_000);
  });

  it('sum a line and give 0 for one point or none', () => {
    expect(lineLengthMeters([])).toBe(0);
    expect(lineLengthMeters([[1, 1]])).toBe(0);
    const line: LonLat[] = [
      [0, 0],
      [0, 1],
      [0, 2],
    ];
    expect(lineLengthMeters(line)).toBeCloseTo(2 * distanceMeters([0, 0], [0, 1]), 3);
  });
});

describe('cleanLine', () => {
  it('rejects non-arrays and lines with fewer than two usable points', () => {
    expect(cleanLine(null)).toBeNull();
    expect(cleanLine('x')).toBeNull();
    expect(cleanLine([[1, 1]])).toBeNull();
    expect(
      cleanLine([
        [1, 1],
        [1, 1],
        [Number.NaN, 2],
      ]),
    ).toBeNull();
  });

  it('drops invalid points and repeats in a row', () => {
    expect(cleanLine([[1, 1, 0], [1, 1], 'junk', [2, 2], [999, 2], [1, 1]])).toEqual([
      [1, 1],
      [2, 2],
      [1, 1],
    ]);
  });
});

describe('decimate', () => {
  const line: LonLat[] = Array.from({ length: 11 }, (_, i) => [i, 0]);

  it('keeps short lines whole (as a copy)', () => {
    const out = decimate(line, 20);
    expect(out).toEqual(line);
    expect(out).not.toBe(line);
  });

  it('keeps both ends and spreads the rest evenly', () => {
    expect(decimate(line, 3)).toEqual([
      [0, 0],
      [5, 0],
      [10, 0],
    ]);
    expect(decimate(line, 2)).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });
});

describe('sanitizeLines', () => {
  it('returns nothing for null, unknown types and empty geometries', () => {
    expect(sanitizeLines(null)).toEqual([]);
    expect(sanitizeLines('x')).toEqual([]);
    expect(sanitizeLines({ type: 'Point', coordinates: [1, 2] })).toEqual([]);
    expect(sanitizeLines({ type: 'MultiLineString', coordinates: null })).toEqual([]);
    expect(sanitizeLines({ type: 'MultiLineString', coordinates: [[[1, 2]]] })).toEqual([]);
  });

  it('accepts a LineString', () => {
    expect(
      sanitizeLines({
        type: 'LineString',
        coordinates: [
          [1, 2],
          [3, 4],
        ],
      }),
    ).toEqual([
      [
        [1, 2],
        [3, 4],
      ],
    ]);
  });

  it('drops exact duplicates forwards and backwards, and puts the longest line first', () => {
    const short: LonLat[] = [
      [0, 0],
      [0, 0.01],
    ];
    const long: LonLat[] = [
      [0, 0],
      [0, 0.01],
      [0, 0.05],
    ];
    const lines = sanitizeLines({
      type: 'MultiLineString',
      coordinates: [short, long, long.toReversed(), short],
    });
    expect(lines).toEqual([long, short]);
  });

  it('caps the number of lines and points', () => {
    const many = Array.from({ length: MAX_LINES_PER_GEOMETRY + 5 }, (_, i) => [
      [0, 0],
      [i + 1, 0],
    ]);
    const capped = sanitizeLines({ type: 'MultiLineString', coordinates: many });
    expect(capped).toHaveLength(MAX_LINES_PER_GEOMETRY);
    expect(capped[0]).toEqual([
      [0, 0],
      [MAX_LINES_PER_GEOMETRY + 5, 0],
    ]);

    const huge = Array.from({ length: MAX_POINTS_PER_LINE + 10 }, (_, i) => [i / 1e6, 0]);
    const [line] = sanitizeLines({ type: 'LineString', coordinates: huge });
    expect(line).toHaveLength(MAX_POINTS_PER_LINE);
  });

  it('makes a MultiLineString, or null with no lines', () => {
    expect(toMultiLineString([])).toBeNull();
    expect(
      toMultiLineString([
        [
          [0, 0],
          [1, 1],
        ],
      ]),
    ).toEqual({
      type: 'MultiLineString',
      coordinates: [
        [
          [0, 0],
          [1, 1],
        ],
      ],
    });
  });
});

describe('lineProjector', () => {
  // About 1.1 km due north from (13, 52), then 0.7 km east.
  const line: LonLat[] = [
    [13, 52],
    [13, 52.01],
    [13.01, 52.01],
  ];
  const project = lineProjector(line);

  it('gives 0 along at the start and the full length at the end', () => {
    expect(project([13, 52]).along).toBeCloseTo(0, 6);
    expect(project([13.01, 52.01]).along).toBeCloseTo(lineLengthMeters(line), -1);
  });

  it('finds the foot of the perpendicular and the distance off the line', () => {
    const p = project([13.001, 52.005]); // 69 m east of the first leg, half way up
    expect(p.along).toBeCloseTo(556, -1);
    expect(p.offset).toBeCloseTo(69, -1);
  });

  it('clamps points beyond the ends', () => {
    expect(project([13, 51.99]).along).toBe(0);
    expect(project([13.05, 52.01]).along).toBeCloseTo(lineLengthMeters(line), -1);
  });

  it('handles a one-point line', () => {
    expect(lineProjector([[13, 52]])([13, 52.001]).along).toBe(0);
  });
});

/** An item a little east of the line x = 0, at latitude `lat`. */
function at(lat: number, name: string): { name: string; position: LonLat } {
  return { name, position: [0.0001, lat] };
}

describe('sortAlongLine', () => {
  const line: LonLat[] = [
    [0, 0],
    [0, 0.1],
  ];

  it('sorts by position along the line, ties in input order', () => {
    const items = [at(0.05, 'c'), at(0.01, 'a'), at(0.05, 'd'), at(0.02, 'b')];
    expect(sortAlongLine(items, line, (i) => i.position).map((i) => i.name)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('keeps the order for an empty line and does not change the input', () => {
    const items = [at(0.05, 'x'), at(0.01, 'y')];
    expect(sortAlongLine(items, [], (i) => i.position)).toEqual(items);
    sortAlongLine(items, line, (i) => i.position);
    expect(items.map((i) => i.name)).toEqual(['x', 'y']);
  });
});
