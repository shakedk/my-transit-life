// A small cache of values by string key, oldest dropped first. The map uses it to hand deck.gl
// the *same* braid input and color function for the same routes across renders and across
// PosterViews on one page, because BraidLayer recomputes whenever they change by reference.

export class KeyedCache<V> {
  private readonly entries = new Map<string, V>();

  constructor(private readonly limit: number) {}

  get(key: string, compute: () => V): V {
    const hit = this.entries.get(key);
    if (hit !== undefined) {
      // Most recently used goes last.
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit;
    }
    const value = compute();
    this.entries.set(key, value);
    if (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
    return value;
  }
}

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

/** A number that names this object (by identity) for as long as it lives. */
export function objectId(value: object): number {
  let id = objectIds.get(value);
  if (id === undefined) {
    id = nextObjectId;
    nextObjectId += 1;
    objectIds.set(value, id);
  }
  return id;
}
