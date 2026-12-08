// A cache for async answers on top of LruCache: identical questions asked while the first is
// still running share its promise, successes are kept for `ttlMs`, and "not found" errors for a
// short while (so a bad id can't make us ask Transitland again and again). Other errors are not
// kept: the next caller tries again.

import { NetworkError } from '@/domain/network';
import { LruCache } from './lru-cache';

type Entry<T> = { ok: true; value: T } | { ok: false; error: NetworkError };

export interface AsyncCacheOptions {
  maxEntries: number;
  /** How long a success is kept. */
  ttlMs: number;
  /** How long a NetworkError('not-found') is kept. */
  notFoundTtlMs: number;
  now?: () => number;
}

export class AsyncCache<T> {
  readonly #entries: LruCache<Entry<T>>;
  readonly #inFlight = new Map<string, Promise<T>>();
  readonly #ttlMs: number;
  readonly #notFoundTtlMs: number;

  constructor({ maxEntries, ttlMs, notFoundTtlMs, now }: AsyncCacheOptions) {
    this.#entries = new LruCache<Entry<T>>({ maxEntries, ...(now ? { now } : {}) });
    this.#ttlMs = ttlMs;
    this.#notFoundTtlMs = notFoundTtlMs;
  }

  /** The cached answer for `key`, else `load()`'s. */
  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.#entries.get(key);
    if (hit) return hit.ok ? Promise.resolve(hit.value) : Promise.reject(hit.error);
    const running = this.#inFlight.get(key);
    if (running) return running;
    const promise = load()
      .then(
        (value) => {
          this.#entries.set(key, { ok: true, value }, this.#ttlMs);
          return value;
        },
        (error: unknown) => {
          if (error instanceof NetworkError && error.code === 'not-found') {
            this.#entries.set(key, { ok: false, error }, this.#notFoundTtlMs);
          }
          throw error;
        },
      )
      .finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, promise);
    return promise;
  }
}
