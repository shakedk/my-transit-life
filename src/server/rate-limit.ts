// A token-bucket rate limiter, kept in memory. Each key (a client's address, or one shared key
// for all calls to Transitland) has a bucket of `capacity` tokens that refills at
// `refillPerSecond`. A request takes one token (or `cost` tokens); with too few left it must wait.
//
// It is per server process, so on a platform with several instances each one counts on its own:
// good enough to stop a runaway client or a loop, not a billing-grade quota (see
// docs/v2/notes/fix-security.md for what a public deployment should add).

import { LruCache } from './lru-cache';

export interface RateLimitOptions {
  /** Most requests in a burst. */
  capacity: number;
  /** Tokens added back per second. */
  refillPerSecond: number;
  /**
   * Most bytes of buckets remembered (default 1 MB: several thousand clients). The least
   * recently seen are forgotten first, which refills them.
   */
  maxBytes?: number;
  /** The clock, in milliseconds. */
  now?: () => number;
}

export interface RateLimitResult {
  ok: boolean;
  /** When `ok` is false: whole seconds until enough tokens are back. */
  retryAfterSeconds: number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

/** A bucket's size besides its key: two numbers and the object around them. */
const BUCKET_BYTES = 64;

export class RateLimiter {
  readonly capacity: number;
  readonly refillPerSecond: number;
  readonly #refillPerMs: number;
  readonly #buckets: LruCache<Bucket>;
  readonly #now: () => number;
  // A forgotten bucket is a full one, so a bucket only needs keeping until it would be full.
  readonly #keepMs: number;

  constructor({ capacity, refillPerSecond, maxBytes = 1 << 20, now = Date.now }: RateLimitOptions) {
    if (!(capacity >= 1) || !(refillPerSecond > 0)) {
      throw new RangeError('capacity must be at least 1 and refillPerSecond above 0');
    }
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.#refillPerMs = refillPerSecond / 1000;
    this.#now = now;
    this.#buckets = new LruCache<Bucket>({ maxBytes, sizeOf: () => BUCKET_BYTES, now });
    this.#keepMs = Math.ceil(capacity / this.#refillPerMs);
  }

  /** The tokens `key` has now (without taking any). */
  available(key: string): number {
    return this.#tokens(key, this.#now());
  }

  /** Takes `cost` tokens (default 1) for `key`, or none when it has fewer. */
  take(key: string, cost = 1): RateLimitResult {
    const now = this.#now();
    const tokens = this.#tokens(key, now);
    if (tokens < cost) {
      this.#buckets.set(key, { tokens, updatedAt: now }, this.#keepMs);
      return { ok: false, retryAfterSeconds: this.#wait(tokens, cost) };
    }
    this.#buckets.set(key, { tokens: tokens - cost, updatedAt: now }, this.#keepMs);
    return { ok: true, retryAfterSeconds: 0 };
  }

  /** Whole seconds until `key` has `cost` tokens (0 when it has them now). */
  retryAfter(key: string, cost = 1): number {
    const tokens = this.#tokens(key, this.#now());
    return tokens >= cost ? 0 : this.#wait(tokens, cost);
  }

  #tokens(key: string, now: number): number {
    const bucket = this.#buckets.get(key);
    if (!bucket) return this.capacity;
    const elapsed = Math.max(0, now - bucket.updatedAt);
    return Math.min(this.capacity, bucket.tokens + elapsed * this.#refillPerMs);
  }

  #wait(tokens: number, cost: number): number {
    const waitMs = (Math.min(cost, this.capacity) - tokens) / this.#refillPerMs;
    return Math.max(1, Math.ceil(waitMs / 1000));
  }
}
