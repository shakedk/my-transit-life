/**
 * A small in-memory stand-in for the Firestore calls our server makes:
 * collection().doc().get/set/delete, collection().add, and
 * where(field, "==", value).limit(n).get(). For unit tests only.
 */
type Data = Record<string, unknown>;

const isPlainObject = (v: unknown): v is Data =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function merge(target: Data, patch: Data): Data {
  const result: Data = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    result[key] =
      isPlainObject(current) && isPlainObject(value)
        ? merge(current, value)
        : value;
  }
  return result;
}

const snapshot = (id: string, data: Data | undefined) => ({
  id,
  exists: data !== undefined,
  get: (field: string) => data?.[field],
  data: () => (data === undefined ? undefined : structuredClone(data)),
});

export function createFakeFirestore() {
  const collections = new Map<string, Map<string, Data>>();
  let nextId = 1;
  const store = (name: string) => {
    let docs = collections.get(name);
    if (!docs) {
      docs = new Map();
      collections.set(name, docs);
    }
    return docs;
  };

  const collection = (name: string) => {
    const docs = store(name);
    const query = (filters: [string, unknown][], limit = Infinity) => ({
      limit: (n: number) => query(filters, n),
      get: async () => {
        const matches = [...docs.entries()]
          .filter(([, data]) => filters.every(([f, v]) => data[f] === v))
          .slice(0, limit)
          .map(([id, data]) => snapshot(id, data));
        return { empty: matches.length === 0, docs: matches };
      },
    });
    return {
      doc: (id: string) => ({
        id,
        get: async () => snapshot(id, docs.get(id)),
        set: async (data: Data, options?: { merge?: boolean }) => {
          const current = docs.get(id);
          docs.set(
            id,
            options?.merge && current ? merge(current, data) : { ...data },
          );
        },
        delete: async () => {
          docs.delete(id);
        },
      }),
      add: async (data: Data) => {
        const id = `doc${nextId++}`;
        docs.set(id, { ...data });
        return { id };
      },
      where: (field: string, _op: "==", value: unknown) =>
        query([[field, value]]),
    };
  };

  return {
    collection,
    dump: (name: string) => Object.fromEntries(store(name)),
  };
}
