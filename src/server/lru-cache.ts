// A small in-memory cache for the API proxy. When it is full, the least recently used entry goes
// first, and every entry expires after its own time to live. One per server process: the route
// handlers share it, so repeated questions cost Transitland nothing (the free tier has a
// monthly request cap).

export interface LruCacheOptions {
  /** Most entries kept. */
  maxEntries: number;
  /** The clock, in milliseconds. Tests pass their own. */
  now?: () => number;
}

interface Entry<V> {
  value: V;
  expiresAt: number;
}

export class LruCache<V> {
  // A Map keeps insertion order: re-inserting on every read puts the newest entries last, so the
  // first key is always the least recently used one.
  readonly #entries = new Map<string, Entry<V>>();
  readonly #maxEntries: number;
  readonly #now: () => number;

  constructor({ maxEntries, now = Date.now }: LruCacheOptions) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError('maxEntries must be a positive integer');
    }
    this.#maxEntries = maxEntries;
    this.#now = now;
  }

  /** The value for `key`, or undefined when it is missing or expired. */
  get(key: string): V | undefined {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.#now()) {
      this.#entries.delete(key);
      return undefined;
    }
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return entry.value;
  }

  /** Stores `value` for `ttlMs` milliseconds. A ttl of 0 or less stores nothing. */
  set(key: string, value: V, ttlMs: number): void {
    this.#entries.delete(key);
    if (!(ttlMs > 0)) return;
    this.#entries.set(key, { value, expiresAt: this.#now() + ttlMs });
    while (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next();
      if (oldest.done) break;
      this.#entries.delete(oldest.value);
    }
  }

  delete(key: string): void {
    this.#entries.delete(key);
  }

  clear(): void {
    this.#entries.clear();
  }

  /** Entries held, including expired ones not yet looked at. */
  get size(): number {
    return this.#entries.size;
  }
}
