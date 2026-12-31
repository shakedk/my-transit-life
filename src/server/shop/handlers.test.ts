import { describe, expect, it } from 'vitest';
import {
  checkoutResponseSchema,
  createOrderResponseSchema,
  orderResponseSchema,
  productsResponseSchema,
} from '@/shop/order';
import { RateLimiter } from '../rate-limit';
import {
  handleCheckout,
  handleConfirm,
  handleCreateOrder,
  handleFile,
  handleOrder,
  handlePrintfulWebhook,
  handleProducts,
  handleRedeem,
  type ShopContext,
} from './handlers';
import { hashInviteCode, memoryInviteStore } from './invites';
import { fakePrintPartner } from './providers';
import { pngHeader, TEST_ADDRESS, testShop } from './testing';

function context(
  options: { on?: boolean; siteUrl?: string | null; free?: boolean } = {},
): ShopContext {
  const { on = true, siteUrl = null, free = false } = options;
  const invites = memoryInviteStore([hashInviteCode('7KQ2-M9XD-4TRB') ?? '']);
  const shop = testShop(
    free ? { free: { invites, print: fakePrintPartner('printful') } } : {},
  ).shop;
  return {
    shop: on ? shop : null,
    limiter: new RateLimiter({ capacity: 100, refillPerSecond: 1 }),
    trustProxy: { kind: 'none' },
    siteUrl,
    log: () => undefined,
  };
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...headers },
  });

const ORDER = {
  productId: 'print-a4-matte',
  orientation: 'portrait',
  networkIds: ['o-u33d-ok'],
  turnstileToken: 't',
};

describe('the shop routes', () => {
  it('do not exist while the shop is off', async () => {
    const off = context({ on: false });
    expect(
      (await handleProducts(new Request('http://localhost/api/shop/products'), off)).status,
    ).toBe(404);
    expect((await handleCreateOrder(post('/api/shop/orders', ORDER), off)).status).toBe(404);
  });

  it('list the products with prices, never cached', async () => {
    const response = await handleProducts(
      new Request('http://localhost/api/shop/products'),
      context(),
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = productsResponseSchema.parse(await response.json());
    expect(body.test).toBe(true);
    expect(body.mode).toBe('paid');
    expect(body.products.map((p) => p.id)).toEqual([
      'print-a4-matte',
      'print-a2-matte',
      'print-a1-matte',
    ]);
  });

  it('refuse other sites, bad JSON and unknown fields', async () => {
    const ctx = context();
    const cross = post('/api/shop/orders', ORDER, { 'sec-fetch-site': 'cross-site' });
    expect((await handleCreateOrder(cross, ctx)).status).toBe(403);
    const bad = new Request('http://localhost/api/shop/orders', {
      method: 'POST',
      body: '{nope',
      headers: { 'content-type': 'application/json' },
    });
    expect((await handleCreateOrder(bad, ctx)).status).toBe(400);
    const extra = await handleCreateOrder(post('/api/shop/orders', { ...ORDER, price: 1 }), ctx);
    expect(extra.status).toBe(400);
    const text = await handleCreateOrder(
      new Request('http://localhost/api/shop/orders', {
        method: 'POST',
        body: JSON.stringify(ORDER),
      }),
      ctx,
    );
    expect(text.status).toBe(400);
  });

  it('refuse a JSON body over 4 KB', async () => {
    const big = { ...ORDER, turnstileToken: 'x'.repeat(5000) };
    expect((await handleCreateOrder(post('/api/shop/orders', big), context())).status).toBe(400);
  });

  it('run an order: create, upload, checkout, confirm, status', async () => {
    const ctx = context({ siteUrl: 'https://transitlife.co' });
    const created = await handleCreateOrder(post('/api/shop/orders', ORDER), ctx);
    expect(created.status).toBe(201);
    const { order, upload } = createOrderResponseSchema.parse(await created.json());
    expect(upload.url).toBe(`/api/shop/orders/${order.id}/file`);

    const wrongType = new Request(`http://localhost${upload.url}`, {
      method: 'PUT',
      body: pngHeader(upload.width, upload.height),
      headers: { 'content-type': 'image/jpeg' },
    });
    expect((await handleFile(wrongType, ctx, order.id, 1000)).status).toBe(400);
    const tooBig = new Request(`http://localhost${upload.url}`, {
      method: 'PUT',
      body: pngHeader(upload.width, upload.height, 2000),
      headers: { 'content-type': 'image/png' },
    });
    expect((await handleFile(tooBig, ctx, order.id, 1000)).status).toBe(400);
    const file = new Request(`http://localhost${upload.url}`, {
      method: 'PUT',
      body: pngHeader(upload.width, upload.height),
      headers: { 'content-type': 'image/png' },
    });
    expect((await handleFile(file, ctx, order.id, 1000)).status).toBe(200);

    const checkout = await handleCheckout(
      post(`/api/shop/orders/${order.id}/checkout`, {}),
      ctx,
      order.id,
    );
    const { redirectUrl } = checkoutResponseSchema.parse(await checkout.json());
    // The return link uses SITE_URL, not the request's host.
    expect(redirectUrl.startsWith(`https://transitlife.co/order/${order.id}?ref=`)).toBe(true);
    const ref = new URL(redirectUrl).searchParams.get('ref');

    const confirmed = await handleConfirm(
      post(`/api/shop/orders/${order.id}/confirm`, { ref }),
      ctx,
      order.id,
    );
    expect(orderResponseSchema.parse(await confirmed.json()).order.status).toBe('submitted');
    const status = await handleOrder(
      new Request(`http://localhost/api/shop/orders/${order.id}`),
      ctx,
      order.id,
    );
    expect(orderResponseSchema.parse(await status.json()).order.status).toBe('submitted');
  });

  it('answer 404 for an id that is not an order id', async () => {
    const response = await handleOrder(
      new Request('http://localhost/api/shop/orders/x'),
      context(),
      '../x',
    );
    expect(response.status).toBe(404);
  });

  it('rate limit each client, and everyone without an address together', async () => {
    const ctx = { ...context(), limiter: new RateLimiter({ capacity: 5, refillPerSecond: 0.001 }) };
    expect((await handleCreateOrder(post('/api/shop/orders', ORDER), ctx)).status).toBe(201);
    const limited = await handleCreateOrder(post('/api/shop/orders', ORDER), ctx);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).not.toBeNull();
  });

  it('run a free order: create, upload, invite code and address, status', async () => {
    const ctx = context({ free: true });
    const products = await handleProducts(new Request('http://localhost/api/shop/products'), ctx);
    expect(productsResponseSchema.parse(await products.json()).mode).toBe('free');
    const created = await handleCreateOrder(post('/api/shop/orders', ORDER), ctx);
    const { order, upload } = createOrderResponseSchema.parse(await created.json());
    const file = new Request(`http://localhost${upload.url}`, {
      method: 'PUT',
      body: pngHeader(upload.width, upload.height),
      headers: { 'content-type': 'image/png' },
    });
    expect((await handleFile(file, ctx, order.id, 1000)).status).toBe(200);
    const path = `/api/shop/orders/${order.id}/redeem`;
    const body = { code: '7kq2-m9xd-4trb', email: 'free@example.com', address: TEST_ADDRESS };

    const noState = { ...body, address: { ...TEST_ADDRESS, country: 'US' } };
    const refused = await handleRedeem(post(path, noState), ctx, order.id);
    expect(refused.status).toBe(400);
    expect(JSON.stringify(await refused.json())).toContain('address.state');
    expect(
      (await handleRedeem(post(path, { ...body, code: '0000-0000-0000' }), ctx, order.id)).status,
    ).toBe(400);

    const redeemed = await handleRedeem(post(path, body), ctx, order.id);
    expect(redeemed.status).toBe(200);
    expect(orderResponseSchema.parse(await redeemed.json()).order).toMatchObject({
      status: 'awaiting_approval',
      free: true,
    });
    // No payment page in the free phase.
    const checkout = await handleCheckout(
      post(`/api/shop/orders/${order.id}/checkout`, {}),
      ctx,
      order.id,
    );
    expect(checkout.status).toBe(400);
  });

  it('refuse an invite code from another site', async () => {
    const response = await handleRedeem(
      post('/api/shop/orders/x/redeem', {}, { 'sec-fetch-site': 'cross-site' }),
      context({ free: true }),
      'x',
    );
    expect(response.status).toBe(403);
  });

  it('take a Printful webhook only with the secret, and read the order back', async () => {
    const secret = 's'.repeat(32);
    const ctx = { ...context({ free: true }), printfulWebhookSecret: secret };
    const hook = (query: string, body: unknown) =>
      handlePrintfulWebhook(post(`/api/shop/printful/webhook${query}`, body), ctx);
    const body = {
      type: 'order_updated',
      data: { order: { external_id: 'tl-AAAAAAAAAAAAAAAAAAAAAA' } },
    };
    expect((await hook('', body)).status).toBe(404);
    expect((await hook(`?secret=${'x'.repeat(32)}`, body)).status).toBe(404);
    const unknown = await hook(`?secret=${secret}`, body);
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ ok: true, status: null });
    const ignored = await hook(`?secret=${secret}`, { type: 'stock_updated' });
    expect(await ignored.json()).toEqual({ ok: true, ignored: true });
    // No secret configured: the route does not exist.
    const off = await handlePrintfulWebhook(
      post(`/api/shop/printful/webhook?secret=${secret}`, body),
      context({ free: true }),
    );
    expect(off.status).toBe(404);
  });
});
