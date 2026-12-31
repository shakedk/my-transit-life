// A Firestore in memory for tests: documents per collection, and transactions that run one at a
// time. `beforeCommit` runs before a transaction's writes are applied; when it returns true the
// attempt is thrown away and the work runs again, as real Firestore does on contention.

import type {
  DocRefLike,
  DocSnapshotLike,
  FirestoreLike,
  TransactionLike,
} from './firestore-store';

type Doc = Record<string, unknown>;

export interface FakeFirestore extends FirestoreLike {
  docs: Map<string, Doc>;
  /**
   * Called before each commit with the attempt number (1, 2, …) and the keys it writes
   * (`collection/id`); true: retry the attempt.
   */
  beforeCommit: (attempt: number, writes: readonly string[]) => boolean;
}

export function fakeFirestore(): FakeFirestore {
  const docs = new Map<string, Doc>();
  let queue: Promise<unknown> = Promise.resolve();
  const snapshot = (key: string): DocSnapshotLike => {
    const data = docs.get(key);
    return { exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined) };
  };
  const keys = new WeakMap<DocRefLike, string>();
  const keyOf = (ref: DocRefLike) => {
    const key = keys.get(ref);
    if (!key) throw new Error('Not a reference from this fake');
    return key;
  };

  const fake: FakeFirestore = {
    docs,
    beforeCommit: () => false,
    collection(name) {
      return {
        doc(id) {
          const key = `${name}/${id}`;
          const ref: DocRefLike = {
            get: () => Promise.resolve(snapshot(key)),
            create(data) {
              if (docs.has(key)) return Promise.reject(new Error('6 ALREADY_EXISTS'));
              docs.set(key, structuredClone(data));
              return Promise.resolve();
            },
          };
          keys.set(ref, key);
          return ref;
        },
      };
    },
    runTransaction(work) {
      const run = async () => {
        for (let attempt = 1; attempt <= 5; attempt++) {
          const writes = new Map<string, Doc>();
          const transaction: TransactionLike = {
            get: (ref) => Promise.resolve(snapshot(keyOf(ref))),
            set: (ref, data) => writes.set(keyOf(ref), structuredClone(data)),
            update(ref, data) {
              const key = keyOf(ref);
              const base = writes.get(key) ?? docs.get(key);
              if (!base) throw new Error('5 NOT_FOUND');
              writes.set(key, { ...structuredClone(base), ...structuredClone(data) });
            },
          };
          // One attempt after the other, on purpose: that is what a retry is.
          // oxlint-disable-next-line no-await-in-loop
          const result = await work(transaction);
          if (fake.beforeCommit(attempt, [...writes.keys()])) continue;
          for (const [key, data] of writes) docs.set(key, data);
          return result;
        }
        throw new Error('10 ABORTED: too much contention');
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    },
  };
  return fake;
}
