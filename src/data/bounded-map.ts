// A Map bounded by size: each entry has a size in bytes (the caller says how big; the live
// provider uses the answer's length), and when the total passes `maxBytes` the oldest entries go
// first. A small in-memory cache for answers the browser already has, so it stays bounded on a
// long editing session however big one route's shape is.

interface Entry<V> {
  value: V;
  bytes: number;
}

export class BoundedMap<V> {
  readonly #entries = new Map<string, Entry<V>>();
  readonly #maxBytes: number;
  #bytes = 0;

  constructor(maxBytes: number) {
    this.#maxBytes = Math.max(1, Math.trunc(maxBytes) || 1);
  }

  get(key: string): V | undefined {
    return this.#entries.get(key)?.value;
  }

  /** Stores `value` (about `bytes` big; at least 1) and returns it. Too big to fit: not kept. */
  set(key: string, value: V, bytes = 1): V {
    this.#drop(key);
    const size = Math.max(1, Number.isFinite(bytes) ? bytes : 1);
    if (size > this.#maxBytes) return value;
    this.#entries.set(key, { value, bytes: size });
    this.#bytes += size;
    while (this.#bytes > this.#maxBytes) {
      const oldest = this.#entries.keys().next();
      if (oldest.done) break;
      this.#drop(oldest.value);
    }
    return value;
  }

  get size(): number {
    return this.#entries.size;
  }

  /** The total size of the entries held. */
  get bytes(): number {
    return this.#bytes;
  }

  #drop(key: string): void {
    const entry = this.#entries.get(key);
    if (!entry) return;
    this.#entries.delete(key);
    this.#bytes -= entry.bytes;
  }
}
