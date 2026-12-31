// The shop's shared contract (browser and server): products, order statuses, and the bodies of
// the /api/shop routes. Prices and statuses are set only by the server (docs/v2/SHOP.md).

import { z } from 'zod';
import { networkIdSchema } from '@/domain/ids';
import { orientationSchema } from '@/domain/paper';
import { addressSchema } from './address';

export const PRODUCT_IDS = ['print-a4-matte', 'print-a2-matte', 'print-a1-matte'] as const;
export const productIdSchema = z.enum(PRODUCT_IDS);
export type ProductId = z.infer<typeof productIdSchema>;

/** Money in the currency's smallest unit (cents). */
export const moneySchema = z.object({
  amount: z.int().min(0).max(1_000_000),
  currency: z.literal('USD'),
});
export type Money = z.infer<typeof moneySchema>;

export const productSchema = z.object({
  id: productIdSchema,
  label: z.string().max(80),
  /** The poster's paper size; the print file is this size at `dpi`, with no bleed. */
  paper: z.enum(['A4', 'A2', 'A1']),
  dpi: z.literal(300),
  /** Shipping included. */
  price: moneySchema,
});
export type Product = z.infer<typeof productSchema>;

/**
 * An order's life: the server makes it `awaiting_file`; the print file moves it to
 * `awaiting_payment`; the payment to `paid`; the print partner's order to `submitted`; its
 * shipment to `shipped`. `failed` and `cancelled` end it. In the free phase an invite code takes
 * the place of the payment: the order goes to the print partner as a draft and waits in
 * `awaiting_approval` until the owner confirms the draft, then it is `submitted`.
 */
export const ORDER_STATUSES = [
  'awaiting_file',
  'awaiting_payment',
  'awaiting_approval',
  'paid',
  'submitted',
  'shipped',
  'failed',
  'cancelled',
] as const;
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

/** The moves each status allows. A move to the same status is a repeat and changes nothing. */
export const ORDER_MOVES: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  awaiting_file: ['awaiting_payment', 'cancelled'],
  awaiting_payment: ['paid', 'awaiting_approval', 'cancelled'],
  awaiting_approval: ['submitted', 'failed', 'cancelled'],
  paid: ['submitted', 'failed'],
  submitted: ['shipped', 'failed'],
  shipped: [],
  failed: [],
  cancelled: [],
};

export function canMove(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_MOVES[from].includes(to);
}

/** 128 random bits, base64url: the order's id and its page's only key. */
export const orderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/u, 'Not an order id.');

/** What anyone with the order's link may see: no address, no email. */
export const publicOrderSchema = z.object({
  id: orderIdSchema,
  status: orderStatusSchema,
  product: productSchema,
  createdAt: z.iso.datetime(),
  /** Free with an invite code (the free phase). */
  free: z.boolean(),
  tracking: z.object({ carrier: z.string().max(80), url: z.url().max(500) }).nullable(),
});
export type PublicOrder = z.infer<typeof publicOrderSchema>;

/** `paid`: the buyer pays on the payment provider's page. `free`: the buyer has an invite code. */
export const SHOP_MODES = ['paid', 'free'] as const;
export const shopModeSchema = z.enum(SHOP_MODES);
export type ShopMode = z.infer<typeof shopModeSchema>;

export const productsResponseSchema = z.object({
  products: z.array(productSchema).max(20),
  /** True while the shop uses fake providers: nothing is charged or printed. */
  test: z.boolean(),
  mode: shopModeSchema,
});

export const createOrderRequestSchema = z.strictObject({
  productId: productIdSchema,
  orientation: orientationSchema,
  /** The poster's systems, for the license check. */
  networkIds: z.array(networkIdSchema).min(1).max(6),
  /** Cloudflare Turnstile's token from the browser. */
  turnstileToken: z.string().max(2048),
});
export type CreateOrderRequest = z.infer<typeof createOrderRequestSchema>;

/**
 * Where and what to upload: a PNG of exactly this pixel size, at most `maxBytes`, with these
 * extra headers. With `finishUrl`, the upload goes straight to storage; then the browser POSTs to
 * `finishUrl` and gets the order back.
 */
export const uploadSchema = z.object({
  url: z.string().max(4000),
  method: z.literal('PUT'),
  contentType: z.literal('image/png'),
  headers: z.record(z.string(), z.string().max(200)),
  finishUrl: z.string().max(2000).nullable(),
  width: z.int().positive(),
  height: z.int().positive(),
  maxBytes: z.int().positive(),
});
export type Upload = z.infer<typeof uploadSchema>;

export const createOrderResponseSchema = z.object({
  order: publicOrderSchema,
  upload: uploadSchema,
});
export const orderResponseSchema = z.object({ order: publicOrderSchema });
export const checkoutResponseSchema = z.object({ redirectUrl: z.string().max(2000) });
export const confirmRequestSchema = z.strictObject({ ref: z.string().min(1).max(200) });

/** The free phase: an invite code takes the place of the payment. */
export const redeemRequestSchema = z.strictObject({
  /** As the buyer typed it; the server normalizes it. */
  code: z.string().trim().min(1, 'Type your invite code.').max(40),
  email: z.email('Type a valid email address.').max(254),
  address: addressSchema,
});
export type RedeemRequest = z.output<typeof redeemRequestSchema>;
export type RedeemInput = z.input<typeof redeemRequestSchema>;
