import { describe, expect, it, vi } from 'vitest';
import { NetworkError } from '@/domain/network';
import { AsyncCache } from './async-cache';

function setup() {
  let t = 0;
  const cache = new AsyncCache<string>({
    maxEntries: 10,
    ttlMs: 1000,
    notFoundTtlMs: 100,
    now: () => t,
  });
  return {
    cache,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('AsyncCache', () => {
  it('keeps a success for its ttl', async () => {
    const { cache, advance } = setup();
    const load = vi.fn<() => Promise<string>>(() => Promise.resolve('v'));
    expect(await cache.get('k', load)).toBe('v');
    advance(999);
    expect(await cache.get('k', load)).toBe('v');
    expect(load).toHaveBeenCalledTimes(1);
    advance(1);
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares one load between callers that ask at the same time', async () => {
    const { cache } = setup();
    let release!: (v: string) => void;
    const gate = new Promise<string>((r) => {
      release = r;
    });
    const load = vi.fn<() => Promise<string>>(() => gate);
    const both = Promise.all([cache.get('k', load), cache.get('k', load)]);
    release('v');
    expect(await both).toEqual(['v', 'v']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps "not found" briefly and forgets other errors', async () => {
    const { cache, advance } = setup();
    const missing = vi.fn<() => Promise<string>>(() =>
      Promise.reject(new NetworkError('not-found', 'nope')),
    );
    await expect(cache.get('a', missing)).rejects.toMatchObject({ code: 'not-found' });
    await expect(cache.get('a', missing)).rejects.toMatchObject({ code: 'not-found' });
    expect(missing).toHaveBeenCalledTimes(1);
    advance(100);
    await expect(cache.get('a', missing)).rejects.toThrow('nope');
    expect(missing).toHaveBeenCalledTimes(2);

    const broken = vi.fn<() => Promise<string>>(() =>
      Promise.reject(new NetworkError('timeout', 'slow')),
    );
    await expect(cache.get('b', broken)).rejects.toThrow('slow');
    await expect(cache.get('b', broken)).rejects.toThrow('slow');
    expect(broken).toHaveBeenCalledTimes(2);
  });
});
