// The /api/shop route handlers: refuse other sites, rate limit, parse the input strictly, call
// the shop service, and answer JSON that matches the contract in src/shop/order.ts. With the
// shop off (no SHOP_ENABLED=1) every route answers 404, as if it did not exist.

import type { z } from 'zod';
import { NetworkError } from '@/domain/network';
import {
  checkoutResponseSchema,
  confirmRequestSchema,
  createOrderRequestSchema,
  createOrderResponseSchema,
  orderIdSchema,
  orderResponseSchema,
  productsResponseSchema,
  redeemRequestSchema,
} from '@/shop/order';
import { errorResponse, isCrossSite, RESOURCE_POLICY } from '../api';
import { clientKey, SHARED_CLIENT, type TrustProxy } from '../client-address';
import type { RateLimiter } from '../rate-limit';
import type { ShopService } from './service';
import { webhookHint, webhookSecretMatches } from './webhook';

export interface ShopContext {
  /** Null when the shop is off: every route answers 404. */
  shop: ShopService | null;
  /** Per client; for SHARED_CLIENT (no client address) one bucket for everyone. */
  limiter: RateLimiter;
  trustProxy: TrustProxy;
  /**
   * The site's public origin (SITE_URL, such as https://transitlife.co) for the payment page's
   * return links. Null: the request's own origin (development and tests only; behind a proxy the
   * Host header is not to be trusted for links).
   */
  siteUrl: string | null;
  /** PRINTFUL_WEBHOOK_SECRET; null: the webhook route answers 404. */
  printfulWebhookSecret?: string | null | undefined;
  log: (message: string) => void;
}

/** Most bytes of a JSON request body. */
const MAX_JSON_BYTES = 4096;

const noStore = { 'cache-control': 'no-store', ...RESOURCE_POLICY } as const;

function json<T>(schema: z.ZodType<T>, value: T, status = 200): Response {
  return Response.json(schema.parse(value), { status, headers: noStore });
}

async function readBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new NetworkError('invalid-input', 'The request is too large.');
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    // Chunks arrive one after the other.
    // oxlint-disable-next-line no-await-in-loop
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      // Stops the upload, then the loop ends.
      // oxlint-disable-next-line no-await-in-loop
      await reader.cancel();
      throw new NetworkError('invalid-input', 'The request is too large.');
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new NetworkError('invalid-input', 'Send JSON.');
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(await readBody(request, MAX_JSON_BYTES)));
  } catch (error) {
    if (error instanceof NetworkError) throw error;
    throw new NetworkError('invalid-input', 'The request is not valid JSON.');
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new NetworkError('invalid-input', `Bad request. ${where}${issue?.message ?? ''}`.trim());
  }
  return result.data;
}

function orderId(raw: string): string {
  const result = orderIdSchema.safeParse(raw);
  if (!result.success) throw new NetworkError('not-found', 'There is no such order.');
  return result.data;
}

/** The site's origin for the payment provider's return links (see ShopContext.siteUrl). */
function origin(request: Request, context: ShopContext): string {
  return context.siteUrl ?? new URL(request.url).origin;
}

/** The checks every shop route shares, then `work`. */
async function run(
  request: Request,
  context: ShopContext,
  work: (shop: ShopService) => Promise<Response>,
  cost = 1,
): Promise<Response> {
  if (!context.shop) return new Response('Not found', { status: 404, headers: noStore });
  if (isCrossSite(request)) {
    return errorResponse(
      new NetworkError('invalid-input', 'Only this site can use this API.'),
      undefined,
      403,
    );
  }
  const key = clientKey(request, context.trustProxy);
  const limit = context.limiter.take(key === SHARED_CLIENT ? 'shared' : key, cost);
  if (!limit.ok) {
    return errorResponse(
      new NetworkError('rate-limited', 'Too many requests. Try again in a moment.'),
      limit.retryAfterSeconds,
    );
  }
  try {
    return await work(context.shop);
  } catch (error) {
    if (error instanceof NetworkError) return errorResponse(error);
    context.log(
      `unexpected ${error instanceof Error ? `${error.name}: ${error.message}` : 'error'}`,
    );
    return errorResponse(new NetworkError('upstream', 'Something went wrong. Try again later.'));
  }
}

/** GET /api/shop/products */
export function handleProducts(request: Request, context: ShopContext): Promise<Response> {
  return run(request, context, (shop) =>
    Promise.resolve(
      json(productsResponseSchema, {
        products: [...shop.products()],
        test: shop.isTest(),
        mode: shop.mode(),
      }),
    ),
  );
}

/** POST /api/shop/orders */
export function handleCreateOrder(request: Request, context: ShopContext): Promise<Response> {
  return run(
    request,
    context,
    async (shop) => {
      const body = await readJson(request, createOrderRequestSchema);
      return json(createOrderResponseSchema, await shop.createOrder(body), 201);
    },
    5,
  );
}

/** GET /api/shop/orders/<id> */
export function handleOrder(request: Request, context: ShopContext, id: string): Promise<Response> {
  return run(request, context, async (shop) =>
    json(orderResponseSchema, { order: await shop.order(orderId(id)) }),
  );
}

/** PUT /api/shop/orders/<id>/file: the print file, a PNG. */
export function handleFile(
  request: Request,
  context: ShopContext,
  id: string,
  maxBytes: number,
): Promise<Response> {
  return run(
    request,
    context,
    async (shop) => {
      if (request.headers.get('content-type') !== 'image/png') {
        throw new NetworkError('invalid-input', 'The print file must be a PNG.');
      }
      const order = await shop.attachFile(orderId(id), await readBody(request, maxBytes));
      return json(orderResponseSchema, { order });
    },
    5,
  );
}

/** POST /api/shop/orders/<id>/file: the browser uploaded the print file straight to storage. */
export function handleFinishUpload(
  request: Request,
  context: ShopContext,
  id: string,
): Promise<Response> {
  return run(request, context, async (shop) =>
    json(orderResponseSchema, { order: await shop.finishUpload(orderId(id)) }),
  );
}

/** POST /api/shop/orders/<id>/checkout: the payment page's URL. */
export function handleCheckout(
  request: Request,
  context: ShopContext,
  id: string,
): Promise<Response> {
  return run(request, context, async (shop) => {
    const ordered = orderId(id);
    const page = `${origin(request, context)}/order/${ordered}`;
    const result = await shop.checkout(ordered, {
      returnUrl: page,
      cancelUrl: `${page}?cancelled=1`,
    });
    return json(checkoutResponseSchema, result);
  });
}

/** POST /api/shop/orders/<id>/redeem: the free phase's invite code and shipping address. */
export function handleRedeem(
  request: Request,
  context: ShopContext,
  id: string,
): Promise<Response> {
  return run(
    request,
    context,
    async (shop) => {
      const body = await readJson(request, redeemRequestSchema);
      return json(orderResponseSchema, { order: await shop.redeem(orderId(id), body) });
    },
    // A wrong code costs more: guessing is slow.
    5,
  );
}

/** Most bytes of a webhook body (Printful's carry the whole order). */
const MAX_WEBHOOK_BYTES = 256 * 1024;

/**
 * POST /api/shop/printful/webhook?secret=…: Printful says an order changed. The body is only a
 * hint (webhook.ts): the order is read back from Printful. Answers 200 for anything it cannot use,
 * so Printful does not retry it; 404 without the right secret.
 */
export function handlePrintfulWebhook(request: Request, context: ShopContext): Promise<Response> {
  return run(request, context, async (shop) => {
    const secret = new URL(request.url).searchParams.get('secret');
    if (!webhookSecretMatches(secret, context.printfulWebhookSecret ?? undefined)) {
      return new Response('Not found', { status: 404, headers: noStore });
    }
    let body: unknown = null;
    try {
      body = JSON.parse(new TextDecoder().decode(await readBody(request, MAX_WEBHOOK_BYTES)));
    } catch {
      body = null;
    }
    const hint = webhookHint(body);
    if (!hint?.orderId) return Response.json({ ok: true, ignored: true }, { headers: noStore });
    const order = await shop.syncPrint(hint.orderId);
    return Response.json({ ok: true, status: order?.status ?? null }, { headers: noStore });
  });
}

/** POST /api/shop/orders/<id>/confirm: the buyer is back from the payment page. */
export function handleConfirm(
  request: Request,
  context: ShopContext,
  id: string,
): Promise<Response> {
  return run(request, context, async (shop) => {
    const { ref } = await readJson(request, confirmRequestSchema);
    return json(orderResponseSchema, { order: await shop.confirm(orderId(id), ref) });
  });
}
