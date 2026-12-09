import { describe, expect, it, vi } from 'vitest';
import { NetworkError } from '@/domain/network';
import { AsyncCache } from './async-cache';

function setup() {
  let t = 0;
  const cache = new AsyncCache<string>({
    maxBytes: 10_000,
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

  it('keeps answers within a byte budget, not a number of entries', async () => {
    const cache = new AsyncCache<string>({ maxBytes: 5_000, ttlMs: 1000, notFoundTtlMs: 100 });
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        cache.get(`k${i}`, () => Promise.resolve('x'.repeat(1_000))),
      ),
    );
    expect(cache.bytes).toBeLessThanOrEqual(5_000);
    const load = vi.fn<() => Promise<string>>(() => Promise.resolve('again'));
    await cache.get('k0', load); // pushed out: loads again
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps an answer for as long as ttlOf says (0: not at all)', async () => {
    let t = 0;
    const cache = new AsyncCache<{ complete: boolean }>({
      maxBytes: 10_000,
      ttlMs: 1000,
      ttlOf: (v) => (v.complete ? 1000 : 10),
      notFoundTtlMs: 100,
      now: () => t,
    });
    const partial = vi.fn<() => Promise<{ complete: boolean }>>(() =>
      Promise.resolve({ complete: false }),
    );
    await cache.get('p', partial);
    t += 9;
    await cache.get('p', partial);
    expect(partial).toHaveBeenCalledTimes(1);
    t += 1;
    await cache.get('p', partial);
    expect(partial).toHaveBeenCalledTimes(2);
  });

  it('refuses new questions while too many are running, and recovers after', async () => {
    const cache = new AsyncCache<string>({
      maxBytes: 10_000,
      ttlMs: 1000,
      notFoundTtlMs: 100,
      maxInFlight: 2,
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slow = () => gate.then(() => 'v');
    const running = [cache.get('a', slow), cache.get('b', slow)];
    await expect(cache.get('c', slow)).rejects.toMatchObject({ code: 'rate-limited' });
    const again = cache.get('a', slow); // the same question joins the running one
    release();
    expect(await Promise.all([...running, again])).toEqual(['v', 'v', 'v']);
    expect(await cache.get('c', () => Promise.resolve('ok'))).toBe('ok');
  });
});
