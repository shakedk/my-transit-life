// The browser's side of /api/shop: small fetch helpers that check every answer against the
// contract (order.ts) and turn error bodies into ShopError with the server's message.

import { apiErrorSchema } from '@/domain/network';
import {
  checkoutResponseSchema,
  createOrderResponseSchema,
  orderResponseSchema,
  productsResponseSchema,
  type CreateOrderRequest,
  type PublicOrder,
  type RedeemInput,
  type Upload,
} from './order';
import type { z } from 'zod';

export class ShopError extends Error {
  override readonly name = 'ShopError';
  constructor(
    message: string,
    /** The server's error code, such as `not-found`, when it sent one. */
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

async function read<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = apiErrorSchema.safeParse(body);
    throw new ShopError(
      error.success ? error.data.error.message : 'The shop did not answer. Try again later.',
      error.success ? error.data.error.code : null,
    );
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new ShopError('The shop sent an answer we could not read.');
  return result.data;
}

const jsonPost = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

/** The products, or null when this server has no shop (404). */
export async function getProducts(signal?: AbortSignal) {
  const response = await fetch('/api/shop/products', { signal: signal ?? null });
  if (response.status === 404) return null;
  return read(response, productsResponseSchema);
}

export async function createOrder(request: CreateOrderRequest) {
  return read(await fetch('/api/shop/orders', jsonPost(request)), createOrderResponseSchema);
}

export async function uploadPrintFile(upload: Upload, file: Blob): Promise<PublicOrder> {
  if (file.size > upload.maxBytes) throw new ShopError('The print file is too large to upload.');
  const response = await fetch(upload.url, {
    method: upload.method,
    headers: { ...upload.headers, 'content-type': upload.contentType },
    body: file,
  }).catch(() => null);
  if (!upload.finishUrl) {
    if (!response) throw new ShopError('The upload stopped. Check your connection and try again.');
    return (await read(response, orderResponseSchema)).order;
  }
  // Straight to storage: its answer is not ours. Then our server checks the file there.
  if (!response?.ok)
    throw new ShopError('The upload stopped. Check your connection and try again.');
  const done = await fetch(upload.finishUrl, { method: 'POST' });
  return (await read(done, orderResponseSchema)).order;
}

export async function startCheckout(orderId: string): Promise<string> {
  const response = await fetch(`/api/shop/orders/${encodeURIComponent(orderId)}/checkout`, {
    method: 'POST',
  });
  return (await read(response, checkoutResponseSchema)).redirectUrl;
}

export async function confirmOrder(orderId: string, ref: string): Promise<PublicOrder> {
  const response = await fetch(
    `/api/shop/orders/${encodeURIComponent(orderId)}/confirm`,
    jsonPost({ ref }),
  );
  return (await read(response, orderResponseSchema)).order;
}

/** The free phase: the invite code and the shipping address. */
export async function redeemInvite(orderId: string, request: RedeemInput): Promise<PublicOrder> {
  const response = await fetch(
    `/api/shop/orders/${encodeURIComponent(orderId)}/redeem`,
    jsonPost(request),
  );
  return (await read(response, orderResponseSchema)).order;
}

export async function getOrder(orderId: string): Promise<PublicOrder> {
  const response = await fetch(`/api/shop/orders/${encodeURIComponent(orderId)}`);
  return (await read(response, orderResponseSchema)).order;
}

/** A PNG's pixel size from its first bytes, or null. */
export async function pngSizeOf(file: Blob): Promise<{ width: number; height: number } | null> {
  const head = new Uint8Array(await file.slice(0, 24).arrayBuffer());
  if (head.length < 24 || head[1] !== 0x50 || head[2] !== 0x4e || head[3] !== 0x47) return null;
  const view = new DataView(head.buffer);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** "$29.00" */
export function formatPrice(price: { amount: number; currency: string }): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: price.currency }).format(
    price.amount / 100,
  );
}
