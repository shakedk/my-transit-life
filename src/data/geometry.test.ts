import { describe, expect, it } from 'vitest';
import type { LonLat } from '@/domain/geo';
import { BoundedMap } from './bounded-map';
import { distanceMeters, lineLengthMeters, longestLine } from './geometry';

describe('distanceMeters and lineLengthMeters', () => {
  it('measure about 111 km per degree of latitude, 0 for one point', () => {
    expect(distanceMeters([0, 0], [0, 1])).toBeCloseTo(111_195, -1);
    expect(lineLengthMeters([[1, 1]])).toBe(0);
    expect(lineLengthMeters([])).toBe(0);
  });
});

describe('longestLine', () => {
  const short: LonLat[] = [
    [0, 0],
    [0, 0.01],
  ];
  const long: LonLat[] = [
    [0, 0],
    [0, 0.01],
    [0.02, 0.01],
  ];

  it('returns undefined for no lines', () => {
    expect(longestLine([])).toBeUndefined();
  });

  it('picks the longest by length, not by point count, first on a tie', () => {
    const many: LonLat[] = [
      [0, 0],
      [0, 0.001],
      [0, 0.002],
      [0, 0.003],
    ];
    expect(longestLine([short, many, long])).toBe(long);
    expect(longestLine([short, [...short]])).toBe(short);
  });
});

describe('BoundedMap', () => {
  it('keeps at most `max` entries, dropping the oldest', () => {
    const map = new BoundedMap<number>(2);
    expect(map.set('a', 1)).toBe(1);
    map.set('b', 2);
    map.set('a', 3); // a is now the newest
    map.set('c', 4);
    expect(map.get('b')).toBeUndefined();
    expect(map.get('a')).toBe(3);
    expect(map.size).toBe(2);
    expect(new BoundedMap<number>(0).set('x', 1)).toBe(1);
  });
});
