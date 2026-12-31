// Print partner webhooks (Printful API v1). Printful signs nothing in v1, so:
//   1. the URL carries a secret (PRINTFUL_WEBHOOK_SECRET), checked in constant time;
//   2. the body is only a hint: we read its order id (external_id `tl-<order id>`) and ask
//      Printful's API for the order's real status and tracking (PrintPartner.lookup);
//   3. the body is never stored (it holds the buyer's address).
// An order only moves forward along ORDER_MOVES (followPartner): a late or repeated webhook
// changes nothing.

import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { canMove, orderIdSchema, type OrderStatus } from '@/shop/order';
import type { PartnerOrderState } from './providers';
import type { Order } from './store';

/** The shortest secret we accept: 24 characters (about 140 random bits in base64url). */
export const MIN_WEBHOOK_SECRET = 24;

/** True when `given` is the secret (constant time; false when either is missing). */
export function webhookSecretMatches(given: string | null, secret: string | undefined): boolean {
  if (!given || !secret || secret.length < MIN_WEBHOOK_SECRET) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const hintSchema = z.object({
  type: z.string().max(64),
  data: z
    .object({ order: z.object({ external_id: z.string().max(64).nullish() }).nullish() })
    .nullish(),
});

/** The type and our order id in a Printful webhook body, or null when it names none of ours. */
export function webhookHint(body: unknown): { type: string; orderId: string | null } | null {
  const hint = hintSchema.safeParse(body);
  if (!hint.success) return null;
  const external = hint.data.data?.order?.external_id ?? '';
  const id = external.startsWith('tl-') ? orderIdSchema.safeParse(external.slice(3)) : null;
  return { type: hint.data.type, orderId: id?.success ? id.data : null };
}

/**
 * The order after the partner's state, or null when nothing changes. It moves forward only:
 * directly when ORDER_MOVES allows it, or through `submitted` to `shipped` (a missed webhook).
 * Tracking is taken whenever the partner has it.
 */
export function followPartner(order: Order, state: PartnerOrderState, now: Date): Order | null {
  const path = pathTo(order.status, state.status);
  const tracking = state.tracking ?? order.tracking;
  const trackingChanged = JSON.stringify(tracking) !== JSON.stringify(order.tracking);
  if (!path)
    return trackingChanged && order.status === 'shipped'
      ? { ...order, tracking, updatedAt: now.toISOString() }
      : null;
  if (path.length === 0 && !trackingChanged) return null;
  const status = path.at(-1) ?? order.status;
  return {
    ...order,
    status,
    tracking,
    ...(status === 'failed' && !order.failure
      ? { failure: 'print partner: the order failed there' }
      : {}),
    updatedAt: now.toISOString(),
  };
}

/** The moves from `from` to `to` ([] when already there), or null when it would go back. */
function pathTo(from: OrderStatus, to: PartnerOrderState['status']): OrderStatus[] | null {
  if (from === to) return [];
  if (canMove(from, to)) return [to];
  if (to === 'shipped' && canMove(from, 'submitted') && canMove('submitted', 'shipped')) {
    return ['submitted', 'shipped'];
  }
  return null;
}
