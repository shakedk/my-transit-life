// Orders on the server. One interface, two stores: in memory (development, tests, one
// instance) and Firestore (firestore-store.ts; SHOP_STORE=firestore).

import { z } from 'zod';
import { orientationSchema, type Orientation } from '@/domain/paper';
import type { Address } from '@/shop/address';
import {
  orderStatusSchema,
  productIdSchema,
  type OrderStatus,
  type ProductId,
  type PublicOrder,
} from '@/shop/order';
import { productById } from './products';

export type { Address };

/** The payment record of a free-phase order: provider `invite`, ref the code's hash. */
export const INVITE_PROVIDER = 'invite';

export interface Order {
  id: string;
  status: OrderStatus;
  productId: ProductId;
  orientation: Orientation;
  networkIds: readonly string[];
  createdAt: string;
  updatedAt: string;
  /** The checked print file, once uploaded. */
  file: { key: string; bytes: number; width: number; height: number } | null;
  /** The payment, or in the free phase the invite (provider `invite`, ref: the code's hash). */
  payment: { provider: string; ref: string } | null;
  buyer: { email: string; address: Address } | null;
  print: { partner: string; ref: string } | null;
  tracking: { carrier: string; url: string } | null;
  /** Why it failed, for the owner (never shown to the buyer). */
  failure: string | null;
}

const nullableText = z.string().nullable();

/** An order as stored: what a store reads back is checked against this, never trusted. */
export const orderRecordSchema = z.object({
  id: z.string().min(1).max(64),
  status: orderStatusSchema,
  productId: productIdSchema,
  orientation: orientationSchema,
  networkIds: z.array(z.string()).max(6),
  createdAt: z.string(),
  updatedAt: z.string(),
  file: z
    .object({ key: z.string(), bytes: z.number(), width: z.number(), height: z.number() })
    .nullable(),
  payment: z.object({ provider: z.string(), ref: z.string() }).nullable(),
  buyer: z
    .object({
      email: z.string(),
      address: z.object({
        name: z.string(),
        line1: z.string(),
        line2: nullableText,
        city: z.string(),
        state: nullableText,
        postalCode: nullableText,
        country: z.string(),
      }),
    })
    .nullable(),
  print: z.object({ partner: z.string(), ref: z.string() }).nullable(),
  tracking: z.object({ carrier: z.string(), url: z.string() }).nullable(),
  failure: nullableText,
});

export interface OrderStore {
  create(order: Order): Promise<void>;
  get(id: string): Promise<Order | null>;
  /**
   * Changes one order: `change` gets the current order and returns the new one, or null to keep
   * it. Returns the order after the change (null when there is no such order). Changes to one
   * order never interleave.
   */
  update(id: string, change: (order: Order) => Order | null): Promise<Order | null>;
}

/** Orders in this process's memory (lost on restart). */
export function memoryOrderStore(): OrderStore {
  const orders = new Map<string, Order>();
  return {
    create(order) {
      if (orders.has(order.id)) return Promise.reject(new Error('Order id already used'));
      orders.set(order.id, order);
      return Promise.resolve();
    },
    get(id) {
      return Promise.resolve(orders.get(id) ?? null);
    },
    update(id, change) {
      const order = orders.get(id);
      if (!order) return Promise.resolve(null);
      const next = change(order);
      if (next) orders.set(id, next);
      return Promise.resolve(next ?? order);
    },
  };
}

/** What anyone with the order's link may see. */
export function publicOrder(order: Order): PublicOrder {
  return {
    id: order.id,
    status: order.status,
    product: productById(order.productId),
    createdAt: order.createdAt,
    free: order.payment?.provider === INVITE_PROVIDER,
    tracking: order.tracking,
  };
}
