// Orders in Firestore (SHOP_STORE=firestore), collection `shop_orders`, one document per order
// (id: the order id). Every change runs in a transaction, so two requests that move the same
// order (a double click, a webhook beside the buyer's page) never both win (store.ts: changes
// to one order never interleave). What is read back is checked against orderRecordSchema.
//
// Only the server reads and writes these documents (the Admin credentials of the backend's
// service account); the Firestore security rules must give browsers no access to `shop_*`.

import { orderRecordSchema, type Order, type OrderStore } from './store';

/** The few Firestore operations we use (the library's Firestore, or a fake in tests). */
export interface DocSnapshotLike {
  readonly exists: boolean;
  data(): unknown;
}
export interface DocRefLike {
  get(): Promise<DocSnapshotLike>;
  /** Fails when the document exists. */
  create(data: Record<string, unknown>): Promise<unknown>;
}
export interface TransactionLike {
  get(ref: DocRefLike): Promise<DocSnapshotLike>;
  set(ref: DocRefLike, data: Record<string, unknown>): unknown;
  update(ref: DocRefLike, data: Record<string, unknown>): unknown;
}
export interface FirestoreLike {
  collection(name: string): { doc(id: string): DocRefLike };
  runTransaction<T>(work: (transaction: TransactionLike) => Promise<T>): Promise<T>;
}

export const ORDERS_COLLECTION = 'shop_orders';

function readOrder(snapshot: DocSnapshotLike): Order | null {
  if (!snapshot.exists) return null;
  const result = orderRecordSchema.safeParse(snapshot.data());
  if (!result.success) throw new Error('A stored order does not match the order record');
  return result.data;
}

/** A plain object for Firestore (it refuses class instances and undefined). */
const record = (order: Order): Record<string, unknown> => ({
  ...order,
  networkIds: [...order.networkIds],
});

export function firestoreOrderStore(db: FirestoreLike, collection = ORDERS_COLLECTION): OrderStore {
  const ref = (id: string) => db.collection(collection).doc(id);
  return {
    async create(order) {
      await ref(order.id).create(record(order));
    },
    async get(id) {
      return readOrder(await ref(id).get());
    },
    update(id, change) {
      // Firestore may run the transaction again on contention: `change` must be pure.
      return db.runTransaction(async (transaction) => {
        const current = readOrder(await transaction.get(ref(id)));
        if (!current) return null;
        const next = change(current);
        if (!next) return current;
        transaction.set(ref(id), record(next));
        return next;
      });
    },
  };
}
