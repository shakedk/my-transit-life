import { describe, expect, it } from 'vitest';
import type { LonLat } from '@/domain/geo';
import { BoundedMap } from './bounded-map';
import { distanceMeters, distanceToLineMeters, lineLengthMeters, longestLine } from './geometry';

describe('distanceMeters and lineLengthMeters', () => {
  it('measure about 111 km per degree of latitude, 0 for one point', () => {
    expect(distanceMeters([0, 0], [0, 1])).toBeCloseTo(111_195, -1);
    expect(lineLengthMeters([[1, 1]])).toBe(0);
    expect(lineLengthMeters([])).toBe(0);
  });
});

describe('distanceToLineMeters', () => {
  // About 3 km west to east along latitude 52 (Berlin).
  const line: LonLat[] = [
    [13.4, 52],
    [13.42, 52],
    [13.44, 52],
  ];

  it('is Infinity for no line, and the plain distance for one point', () => {
    expect(distanceToLineMeters([13.4, 52], [])).toBe(Number.POSITIVE_INFINITY);
    expect(distanceToLineMeters([13.4, 52.001], [[13.4, 52]])).toBeCloseTo(111.2, 0);
  });

  it('measures across to the nearest segment, and to the end beyond it', () => {
    expect(distanceToLineMeters([13.43, 52], line)).toBeCloseTo(0, 6);
    // 0.0005° of latitude north of the middle of the second segment: about 56 m.
    expect(distanceToLineMeters([13.43, 52.0005], line)).toBeCloseTo(55.6, 0);
    // West of the start: the distance to the first point.
    const west: LonLat = [13.399, 52];
    expect(distanceToLineMeters(west, line)).toBeCloseTo(distanceMeters(west, [13.4, 52]), 0);
  });

  it('handles repeated points and lines across the antimeridian', () => {
    expect(distanceToLineMeters([13.41, 52.001], [line[0]!, line[0]!, line[1]!])).toBeCloseTo(
      111.2,
      0,
    );
    const across: LonLat[] = [
      [179.9, 0],
      [-179.9, 0],
    ];
    expect(distanceToLineMeters([180, 0.001], across)).toBeCloseTo(111.2, 0);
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
