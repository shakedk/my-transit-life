// A cache for async answers on top of LruCache: identical questions asked while the first is
// still running share its promise, successes are kept for `ttlMs` (or what `ttlOf` says for that
// answer), and "not found" errors for a short while (so a bad id can't make us ask Transitland
// again and again). Other errors are not kept: the next caller tries again.
//
// Both maps are bounded: the answers by bytes (LruCache), the questions in flight by number.

import { NetworkError } from '@/domain/network';
import { jsonSize, LruCache } from './lru-cache';

type Entry<T> = { ok: true; value: T } | { ok: false; error: NetworkError };

export interface AsyncCacheOptions<T> {
  /** Most bytes of answers kept (see LruCache). */
  maxBytes: number;
  /** About how many bytes an answer holds; default: its JSON length. */
  sizeOf?: (value: T) => number;
  /** How long a success is kept. */
  ttlMs: number;
  /** How long this success is kept, when it differs from `ttlMs` (0: not kept at all). */
  ttlOf?: (value: T) => number;
  /** How long a NetworkError('not-found') is kept. */
  notFoundTtlMs: number;
  /** Most different questions running at once; more are refused as busy. Default 256. */
  maxInFlight?: number;
  now?: () => number;
}

/** A "not found" entry's size: the error and its short message. */
const ERROR_BYTES = 256;

export class AsyncCache<T> {
  readonly #entries: LruCache<Entry<T>>;
  readonly #inFlight = new Map<string, Promise<T>>();
  readonly #ttlMs: number;
  readonly #ttlOf: ((value: T) => number) | undefined;
  readonly #notFoundTtlMs: number;
  readonly #maxInFlight: number;

  constructor(options: AsyncCacheOptions<T>) {
    const { maxBytes, sizeOf = jsonSize, ttlMs, ttlOf, notFoundTtlMs, now } = options;
    this.#entries = new LruCache<Entry<T>>({
      maxBytes,
      sizeOf: (entry) => (entry.ok ? sizeOf(entry.value) : ERROR_BYTES),
      ...(now ? { now } : {}),
    });
    this.#ttlMs = ttlMs;
    this.#ttlOf = ttlOf;
    this.#notFoundTtlMs = notFoundTtlMs;
    this.#maxInFlight = options.maxInFlight ?? 256;
  }

  /** The cached answer for `key`, else `load()`'s. */
  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.#entries.get(key);
    if (hit) return hit.ok ? Promise.resolve(hit.value) : Promise.reject(hit.error);
    const running = this.#inFlight.get(key);
    if (running) return running;
    if (this.#inFlight.size >= this.#maxInFlight) {
      return Promise.reject(
        new NetworkError('rate-limited', 'Live data is busy right now. Try again in a minute.'),
      );
    }
    const promise = load()
      .then(
        (value) => {
          const ttl = this.#ttlOf ? this.#ttlOf(value) : this.#ttlMs;
          this.#entries.set(key, { ok: true, value }, ttl);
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

  /** Total bytes of the answers held (for tests and logs). */
  get bytes(): number {
    return this.#entries.bytes;
  }
}
