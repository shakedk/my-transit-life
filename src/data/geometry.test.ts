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

  it('is bounded by bytes: one big answer pushes out several small ones', () => {
    const map = new BoundedMap<string>(1_000);
    for (let i = 0; i < 10; i++) map.set(`s${i}`, 'small', 50);
    expect(map.bytes).toBe(500);
    map.set('big', 'big', 800);
    expect(map.bytes).toBeLessThanOrEqual(1_000);
    expect(map.get('big')).toBe('big');
    expect(map.get('s0')).toBeUndefined();
    expect(map.get('s9')).toBe('small');
  });

  it('returns but never keeps a value bigger than the whole map', () => {
    const map = new BoundedMap<string>(100);
    map.set('a', 'a', 10);
    expect(map.set('huge', 'h', 101)).toBe('h');
    expect(map.get('huge')).toBeUndefined();
    expect(map.get('a')).toBe('a');
    map.set('a', 'b', Number.NaN);
    expect(map.bytes).toBe(1);
  });
});
