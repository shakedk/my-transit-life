// A token-bucket rate limiter, kept in memory. Each key (a client's IP address, or one shared
// key for all calls to Transitland) has a bucket of `capacity` tokens that refills at
// `refillPerSecond`. A request takes one token; with none left it must wait.
//
// It is per server process, so on a platform with several instances each one counts on its own:
// good enough to stop a runaway client or a loop, not a billing-grade quota.

import { LruCache } from './lru-cache';

export interface RateLimitOptions {
  /** Most requests in a burst. */
  capacity: number;
  /** Tokens added back per second. */
  refillPerSecond: number;
  /** Most keys remembered (the least recently seen are forgotten, which refills them). */
  maxKeys?: number;
  /** The clock, in milliseconds. */
  now?: () => number;
}

export interface RateLimitResult {
  ok: boolean;
  /** When `ok` is false: whole seconds until a token is back. */
  retryAfterSeconds: number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

export class RateLimiter {
  readonly #capacity: number;
  readonly #refillPerMs: number;
  readonly #buckets: LruCache<Bucket>;
  readonly #now: () => number;
  // A forgotten bucket is a full one, so a bucket only needs keeping until it would be full.
  readonly #keepMs: number;

  constructor({ capacity, refillPerSecond, maxKeys = 10_000, now = Date.now }: RateLimitOptions) {
    if (!(capacity >= 1) || !(refillPerSecond > 0)) {
      throw new RangeError('capacity must be at least 1 and refillPerSecond above 0');
    }
    this.#capacity = capacity;
    this.#refillPerMs = refillPerSecond / 1000;
    this.#now = now;
    this.#buckets = new LruCache<Bucket>({ maxEntries: maxKeys, now });
    this.#keepMs = Math.ceil(capacity / this.#refillPerMs);
  }

  /** Takes one token for `key`. */
  take(key: string): RateLimitResult {
    const now = this.#now();
    const bucket = this.#buckets.get(key) ?? { tokens: this.#capacity, updatedAt: now };
    const elapsed = Math.max(0, now - bucket.updatedAt);
    const tokens = Math.min(this.#capacity, bucket.tokens + elapsed * this.#refillPerMs);
    if (tokens < 1) {
      this.#buckets.set(key, { tokens, updatedAt: now }, this.#keepMs);
      const waitMs = (1 - tokens) / this.#refillPerMs;
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
    }
    this.#buckets.set(key, { tokens: tokens - 1, updatedAt: now }, this.#keepMs);
    return { ok: true, retryAfterSeconds: 0 };
  }
}
