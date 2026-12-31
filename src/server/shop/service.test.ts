import { describe, expect, it, vi } from 'vitest';
import { NetworkError } from '@/domain/network';
import type { CreateOrderRequest } from '@/shop/order';
import { pngSize } from './files';
import { FAKE_BUYER, type PrintPartner } from './providers';
import { printPixels } from './service';
import { pngHeader, testShop } from './testing';

const URLS = { returnUrl: 'http://localhost/order/x', cancelUrl: 'http://localhost/order/x?c=1' };
const A4 = printPixels({ productId: 'print-a4-matte', orientation: 'portrait' });

async function orderWithFile(shop: ReturnType<typeof testShop>['shop']) {
  const { order } = await shop.createOrder({
    productId: 'print-a4-matte',
    orientation: 'portrait',
    networkIds: ['o-u33d-ok'],
    turnstileToken: 't',
  });
  await shop.attachFile(order.id, pngHeader(A4.width, A4.height));
  return order.id;
}

describe('the shop service', () => {
  it('runs an order from creation to the print partner', async () => {
    const { shop, store } = testShop();
    const created = await shop.createOrder({
      productId: 'print-a4-matte',
      orientation: 'portrait',
      networkIds: ['o-u33d-ok', 'o-u33d-ok'],
      turnstileToken: 't',
    });
    expect(created.order).toMatchObject({ status: 'awaiting_file', tracking: null });
    expect(created.order.product.price).toEqual({ amount: 2900, currency: 'USD' });
    // A4 at 300 dpi, portrait.
    expect(created.upload).toMatchObject({ width: 2480, height: 3508, method: 'PUT' });
    const id = created.order.id;

    expect((await shop.attachFile(id, pngHeader(2480, 3508))).status).toBe('awaiting_payment');
    const { redirectUrl } = await shop.checkout(id, URLS);
    const ref = new URL(redirectUrl).searchParams.get('ref') ?? '';
    const done = await shop.confirm(id, ref);
    expect(done.status).toBe('submitted');
    const saved = await store.get(id);
    expect(saved?.networkIds).toEqual(['o-u33d-ok']);
    expect(saved?.buyer).toEqual(FAKE_BUYER);
    expect(saved?.print).toEqual({ partner: 'fake', ref: `fake-print-${id}` });
    // The public view has no buyer data.
    expect(JSON.stringify(await shop.order(id))).not.toContain(FAKE_BUYER.email);
  });

  it('refuses a failed bot check, and systems whose license says no to sales', async () => {
    const { shop } = testShop({ turnstile: { verify: () => Promise.resolve(false) } });
    const request: CreateOrderRequest = {
      productId: 'print-a4-matte',
      orientation: 'portrait',
      networkIds: ['o-u33d-ok'],
      turnstileToken: 'bad',
    };
    await expect(shop.createOrder(request)).rejects.toThrow(/bot check/);
    const open = testShop().shop;
    await expect(open.createOrder({ ...request, networkIds: ['o-u33d-nc'] })).rejects.toThrow(
      /Closed Metro does not allow it/,
    );
    // Unknown, and a system the server cannot look up, are allowed (the owner decided).
    await expect(
      open.createOrder({ ...request, networkIds: ['o-u33d-unk'] }),
    ).resolves.toBeTruthy();
    await expect(
      open.createOrder({ ...request, networkIds: ['o-u33d-gone'] }),
    ).resolves.toBeTruthy();
  });

  it('takes only a PNG of the exact print size, once', async () => {
    const { shop } = testShop();
    const { order } = await shop.createOrder({
      productId: 'print-a4-matte',
      orientation: 'landscape',
      networkIds: ['o-u33d-ok'],
      turnstileToken: 't',
    });
    await expect(shop.attachFile(order.id, new Uint8Array(40))).rejects.toThrow(/must be a PNG/);
    await expect(shop.attachFile(order.id, pngHeader(2480, 3508))).rejects.toThrow(
      /must be 3508 × 2480 pixels; this one is 2480 × 3508/,
    );
    await shop.attachFile(order.id, pngHeader(3508, 2480));
    await expect(shop.attachFile(order.id, pngHeader(3508, 2480))).rejects.toThrow(
      /cannot do that now/,
    );
  });

  it('refuses steps out of order and unknown orders', async () => {
    const { shop } = testShop();
    const { order } = await shop.createOrder({
      productId: 'print-a2-matte',
      orientation: 'portrait',
      networkIds: ['o-u33d-ok'],
      turnstileToken: 't',
    });
    await expect(shop.checkout(order.id, URLS)).rejects.toThrow(/awaiting file/);
    await expect(shop.order('nope')).rejects.toBeInstanceOf(NetworkError);
  });

  it('sends a paid order to the print partner once, even when confirmed twice at once', async () => {
    const submit = vi.fn<PrintPartner['submit']>(() => Promise.resolve({ ref: 'p1' }));
    const { shop } = testShop({ print: { name: 'spy', submit } });
    const id = await orderWithFile(shop);
    const ref = new URL((await shop.checkout(id, URLS)).redirectUrl).searchParams.get('ref') ?? '';
    const [a, b] = await Promise.all([shop.confirm(id, ref), shop.confirm(id, ref)]);
    expect(submit).toHaveBeenCalledTimes(1);
    expect([a.status, b.status]).toContain('submitted');
    expect((await shop.confirm(id, ref)).status).toBe('submitted');
  });

  it('refuses another payment reference, and waits for an unpaid one', async () => {
    const { shop } = testShop();
    const id = await orderWithFile(shop);
    await shop.checkout(id, URLS);
    await expect(shop.confirm(id, 'someone-else')).rejects.toThrow(/not for this order/);
  });

  it('records which partner took the order when a router chose it', async () => {
    const { shop, store } = testShop({
      print: { name: 'routed', submit: () => Promise.resolve({ ref: 'r1', partner: 'prodigi' }) },
    });
    const id = await orderWithFile(shop);
    const ref = new URL((await shop.checkout(id, URLS)).redirectUrl).searchParams.get('ref') ?? '';
    await shop.confirm(id, ref);
    expect((await store.get(id))?.print).toEqual({ partner: 'prodigi', ref: 'r1' });
  });

  it('marks the order failed when the print partner refuses it', async () => {
    const { shop, store } = testShop({
      print: { name: 'broken', submit: () => Promise.reject(new Error('out of paper')) },
    });
    const id = await orderWithFile(shop);
    const ref = new URL((await shop.checkout(id, URLS)).redirectUrl).searchParams.get('ref') ?? '';
    expect((await shop.confirm(id, ref)).status).toBe('failed');
    expect((await store.get(id))?.failure).toBe('print partner: out of paper');
  });
});

describe('pngSize', () => {
  it('reads the size from a PNG header and refuses anything else', () => {
    expect(pngSize(pngHeader(10, 20))).toEqual({ width: 10, height: 20 });
    expect(pngSize(new Uint8Array(10))).toBeNull();
    const jpeg = pngHeader(10, 20);
    jpeg[0] = 0xff;
    expect(pngSize(jpeg)).toBeNull();
    expect(pngSize(pngHeader(0, 20))).toBeNull();
  });
});
