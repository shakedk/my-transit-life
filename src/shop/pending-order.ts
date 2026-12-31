// The free order whose print file is uploaded but whose invite code was not accepted yet, kept in
// the browser's local storage for 24 hours (owner, 2026-12-31). After a page refresh, a fixed code
// is sent for the same order, with no new print file. Kept: the order id, the size and the
// poster's fingerprint, nothing personal (no code, no address). Dropped when it expires, when the
// poster changed since the upload, or when the order goes through.

import { z } from 'zod';
import { orderIdSchema, productIdSchema, type ProductId } from './order';

const KEY = 'transit-life:pending-order';
/** How long a stored order is used. */
export const PENDING_ORDER_TTL_MS = 24 * 60 * 60 * 1000;

const pendingSchema = z.object({
  orderId: orderIdSchema,
  productId: productIdSchema,
  /** posterFingerprint of the poster as uploaded. */
  poster: z.string().max(64),
  savedAt: z.number(),
});
export type PendingOrder = z.infer<typeof pendingSchema>;

/** The few Storage methods we use (window.localStorage, or a fake in tests). */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** local storage, or null where there is none (server, private mode that refuses it). */
function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** A short fingerprint of the poster as saved (FNV-1a over its JSON): equal posters, equal text. */
export function posterFingerprint(poster: unknown): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(poster)) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function savePendingOrder(
  order: { orderId: string; productId: ProductId; poster: string },
  now = Date.now(),
  store: KeyValueStore | null = browserStore(),
): void {
  try {
    store?.setItem(KEY, JSON.stringify({ ...order, savedAt: now }));
  } catch {
    // Storage full or refused: the order still works, only not after a refresh.
  }
}

/** The stored order for this poster and size, or null (expired, another poster, none). */
export function loadPendingOrder(
  want: { productId: ProductId; poster: string },
  now = Date.now(),
  store: KeyValueStore | null = browserStore(),
): PendingOrder | null {
  if (!store) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(KEY) ?? 'null');
  } catch {
    parsed = null;
  }
  const result = pendingSchema.safeParse(parsed);
  if (!result.success) return null;
  const pending = result.data;
  if (now - pending.savedAt > PENDING_ORDER_TTL_MS || now < pending.savedAt) {
    clearPendingOrder(store);
    return null;
  }
  return pending.poster === want.poster && pending.productId === want.productId ? pending : null;
}

export function clearPendingOrder(store: KeyValueStore | null = browserStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    // Nothing to do.
  }
}
