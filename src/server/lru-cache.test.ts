import { describe, expect, it } from 'vitest';
import { entryOverhead, jsonSize, LruCache } from './lru-cache';

function clock(start = 0) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

/** A cache whose entries all cost 100 bytes besides their 1-character key. */
const ENTRY = 100 + entryOverhead('a');
function sized<V>(entries: number, now?: () => number) {
  return new LruCache<V>({ maxBytes: ENTRY * entries, sizeOf: () => 100, ...(now ? { now } : {}) });
}

describe('LruCache', () => {
  it('rejects a size that is not a positive integer', () => {
    for (const maxBytes of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new LruCache({ maxBytes, sizeOf: () => 1 })).toThrow(RangeError);
    }
  });

  it('returns undefined for a missing key', () => {
    expect(sized<number>(2).get('nope')).toBeUndefined();
  });

  it('stores nothing for a ttl of 0, a negative ttl or NaN', () => {
    const cache = sized<number>(2);
    cache.set('a', 1, 0);
    cache.set('b', 1, -5);
    cache.set('c', 1, Number.NaN);
    expect(cache.size).toBe(0);
    expect(cache.bytes).toBe(0);
  });

  it('expires entries after their ttl', () => {
    const c = clock();
    const cache = sized<string>(5, c.now);
    cache.set('a', 'x', 1000);
    c.advance(999);
    expect(cache.get('a')).toBe('x');
    c.advance(1);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
    expect(cache.bytes).toBe(0);
  });

  it('drops the least recently used entries when over its byte budget', () => {
    const cache = sized<number>(2);
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    expect(cache.get('a')).toBe(1); // a is now the most recent
    cache.set('c', 3, 1000);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.bytes).toBe(2 * ENTRY);
  });

  it('counts bytes, not entries: one big answer pushes out many small ones', () => {
    const cache = new LruCache<string>({ maxBytes: 10_000, sizeOf: (v) => v.length });
    for (let i = 0; i < 20; i++) cache.set(`small${i}`, 'x'.repeat(100), 1000);
    expect(cache.size).toBe(20);
    cache.set('big', 'y'.repeat(8_000), 1000);
    expect(cache.get('big')).toHaveLength(8_000);
    expect(cache.bytes).toBeLessThanOrEqual(10_000);
    expect(cache.size).toBeLessThan(20);
    expect(cache.get('small19')).toBeDefined(); // the newest small ones stay
    expect(cache.get('small0')).toBeUndefined();
  });

  it('never stores a value bigger than the whole cache, and keeps what it had', () => {
    const cache = new LruCache<string>({ maxBytes: 1_000, sizeOf: (v) => v.length });
    cache.set('a', 'x', 1000);
    cache.set('huge', 'z'.repeat(5_000), 1000);
    expect(cache.get('huge')).toBeUndefined();
    expect(cache.get('a')).toBe('x');
  });

  it('treats a size that is not a number as 0, never as a way past the budget', () => {
    const cache = new LruCache<number>({ maxBytes: 1_000, sizeOf: () => Number.NaN });
    cache.set('a', 1, 1000);
    expect(cache.bytes).toBe(entryOverhead('a'));
    const negative = new LruCache<number>({ maxBytes: 1_000, sizeOf: () => -1e9 });
    negative.set('a', 1, 1000);
    expect(negative.bytes).toBe(entryOverhead('a'));
  });

  it('counts long keys: a flood of unique long keys stays within the budget', () => {
    const cache = new LruCache<number>({ maxBytes: 50_000, sizeOf: () => 8 });
    for (let i = 0; i < 10_000; i++) cache.set(`${'k'.repeat(200)}${i}`, i, 1000);
    expect(cache.bytes).toBeLessThanOrEqual(50_000);
    expect(cache.size).toBeLessThan(200);
  });

  it('replaces a value and its ttl, and its size', () => {
    const c = clock();
    const cache = new LruCache<string>({ maxBytes: 10_000, sizeOf: (v) => v.length, now: c.now });
    cache.set('a', 'x'.repeat(500), 10);
    cache.set('a', 'y', 1000);
    c.advance(500);
    expect(cache.get('a')).toBe('y');
    expect(cache.size).toBe(1);
    expect(cache.bytes).toBe(1 + entryOverhead('a'));
  });

  it('deletes and clears', () => {
    const cache = sized<number>(3);
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    cache.delete('a');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.bytes).toBe(ENTRY);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.bytes).toBe(0);
  });
});

describe('jsonSize', () => {
  it('is the JSON length, 0 for undefined', () => {
    expect(jsonSize({ a: [1, 2] })).toBe('{"a":[1,2]}'.length);
    expect(jsonSize(undefined)).toBe(0);
    expect(jsonSize(null)).toBe(4);
  });
});
