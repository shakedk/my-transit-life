// A small in-memory cache for the API proxy, bounded by size: each entry has a size (about its
// bytes, from `sizeOf`), and when the total passes `maxBytes` the least recently used entries go
// first. Every entry also expires after its own time to live. One per server process: the route
// handlers share it, so repeated questions cost Transitland nothing (the free tier has a monthly
// request cap).
//
// Why bytes and not a number of entries: one route's shape can be 1,000 times bigger than
// another's, so "500 entries" can mean 5 MB or 5 GB. A byte budget holds either way.

export interface LruCacheOptions<V> {
  /** Most total size kept (the sum of `sizeOf` over the entries). */
  maxBytes: number;
  /** About how many bytes `value` (stored under `key`) holds. */
  sizeOf: (value: V, key: string) => number;
  /** The clock, in milliseconds. Tests pass their own. */
  now?: () => number;
}

interface Entry<V> {
  value: V;
  expiresAt: number;
  size: number;
}

/** About how many bytes a value takes as JSON (UTF-16 code units, so ASCII text = bytes). */
export function jsonSize(value: unknown): number {
  return JSON.stringify(value)?.length ?? 0;
}

/** A fixed overhead per entry: the Map slot, the entry object and its key. */
export function entryOverhead(key: string): number {
  return 64 + key.length * 2;
}

export class LruCache<V> {
  // A Map keeps insertion order: re-inserting on every read puts the newest entries last, so the
  // first key is always the least recently used one.
  readonly #entries = new Map<string, Entry<V>>();
  readonly #maxBytes: number;
  readonly #sizeOf: (value: V, key: string) => number;
  readonly #now: () => number;
  #bytes = 0;

  constructor({ maxBytes, sizeOf, now = Date.now }: LruCacheOptions<V>) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
      throw new RangeError('maxBytes must be a positive integer');
    }
    this.#maxBytes = maxBytes;
    this.#sizeOf = sizeOf;
    this.#now = now;
  }

  /** The value for `key`, or undefined when it is missing or expired. */
  get(key: string): V | undefined {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    this.#remove(key, entry);
    if (entry.expiresAt <= this.#now()) return undefined;
    this.#entries.set(key, entry);
    this.#bytes += entry.size;
    return entry.value;
  }

  /**
   * Stores `value` for `ttlMs` milliseconds. A ttl of 0 or less stores nothing, and neither does
   * a value bigger than the whole cache (it would only push everything else out).
   */
  set(key: string, value: V, ttlMs: number): void {
    this.delete(key);
    if (!(ttlMs > 0)) return;
    const measured = this.#sizeOf(value, key);
    const size = entryOverhead(key) + (Number.isFinite(measured) ? Math.max(0, measured) : 0);
    if (size > this.#maxBytes) return;
    this.#entries.set(key, { value, expiresAt: this.#now() + ttlMs, size });
    this.#bytes += size;
    this.#evict();
  }

  delete(key: string): void {
    const entry = this.#entries.get(key);
    if (entry) this.#remove(key, entry);
  }

  clear(): void {
    this.#entries.clear();
    this.#bytes = 0;
  }

  /** Entries held, including expired ones not yet looked at. */
  get size(): number {
    return this.#entries.size;
  }

  /** The total size of the entries held. */
  get bytes(): number {
    return this.#bytes;
  }

  #remove(key: string, entry: Entry<V>): void {
    this.#entries.delete(key);
    this.#bytes -= entry.size;
  }

  #evict(): void {
    while (this.#bytes > this.#maxBytes) {
      const oldest = this.#entries.entries().next();
      if (oldest.done) break;
      this.#remove(oldest.value[0], oldest.value[1]);
    }
  }
}
