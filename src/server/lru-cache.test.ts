import { describe, expect, it } from 'vitest';
import { LruCache } from './lru-cache';

function clock(start = 0) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('LruCache', () => {
  it('rejects a size that is not a positive integer', () => {
    for (const maxEntries of [0, -1, 1.5, Number.NaN]) {
      expect(() => new LruCache({ maxEntries })).toThrow(RangeError);
    }
  });

  it('returns undefined for a missing key', () => {
    expect(new LruCache<number>({ maxEntries: 2 }).get('nope')).toBeUndefined();
  });

  it('stores nothing for a ttl of 0, a negative ttl or NaN', () => {
    const cache = new LruCache<number>({ maxEntries: 2 });
    cache.set('a', 1, 0);
    cache.set('b', 1, -5);
    cache.set('c', 1, Number.NaN);
    expect(cache.size).toBe(0);
  });

  it('expires entries after their ttl', () => {
    const c = clock();
    const cache = new LruCache<string>({ maxEntries: 5, now: c.now });
    cache.set('a', 'x', 1000);
    c.advance(999);
    expect(cache.get('a')).toBe('x');
    c.advance(1);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('drops the least recently used entry when full', () => {
    const cache = new LruCache<number>({ maxEntries: 2 });
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    expect(cache.get('a')).toBe(1); // a is now the most recent
    cache.set('c', 3, 1000);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('replaces a value and its ttl', () => {
    const c = clock();
    const cache = new LruCache<number>({ maxEntries: 2, now: c.now });
    cache.set('a', 1, 10);
    cache.set('a', 2, 1000);
    c.advance(500);
    expect(cache.get('a')).toBe(2);
    expect(cache.size).toBe(1);
  });

  it('deletes and clears', () => {
    const cache = new LruCache<number>({ maxEntries: 3 });
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    cache.delete('a');
    expect(cache.get('a')).toBeUndefined();
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
