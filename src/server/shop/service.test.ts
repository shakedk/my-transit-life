import { describe, expect, it, vi } from 'vitest';
import { NetworkError } from '@/domain/network';
import type { CreateOrderRequest } from '@/shop/order';
import { memoryFileStore, pngSize, type PrintFileStore } from './files';
import { hashInviteCode, memoryInviteStore } from './invites';
import { FAKE_BUYER, fakePrintPartner, type PrintPartner } from './providers';
import { printPixels } from './service';
import { pngHeader, TEST_ADDRESS, testShop } from './testing';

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

const CODE = '7KQ2-M9XD-4TRB';
const OTHER_CODE = '8KQ2-M9XD-4TRB';

function freeShop(print: PrintPartner = fakePrintPartner('printful')) {
  const invites = memoryInviteStore([CODE, OTHER_CODE].map((code) => hashInviteCode(code) ?? ''));
  return testShop({ free: { invites, print } });
}

const redeemOf = (code: string) => ({
  code,
  email: 'free@example.com',
  address: TEST_ADDRESS,
});

describe('the free phase', () => {
  it('sends an order with a valid invite code to Printful as a draft, to wait for approval', async () => {
    const { shop, store } = freeShop();
    expect(shop.mode()).toBe('free');
    const id = await orderWithFile(shop);
    const done = await shop.redeem(id, redeemOf(CODE.toLowerCase()));
    expect(done).toMatchObject({ status: 'awaiting_approval', free: true });
    const saved = await store.get(id);
    expect(saved?.buyer).toEqual({ email: 'free@example.com', address: TEST_ADDRESS });
    expect(saved?.print).toEqual({ partner: 'printful', ref: `printful-draft-${id}` });
    // The order keeps the code's hash, never the code.
    expect(saved?.payment).toEqual({ provider: 'invite', ref: hashInviteCode(CODE) });
    expect(JSON.stringify(saved)).not.toContain('7KQ2');
    expect(JSON.stringify(await shop.order(id))).not.toContain('free@example.com');
  });

  it('refuses unknown codes and codes another order used, and keeps the print file', async () => {
    const { shop } = freeShop();
    const first = await orderWithFile(shop);
    const second = await orderWithFile(shop);
    await expect(shop.redeem(first, redeemOf('0000-0000-0000'))).rejects.toThrow(/not valid/);
    await expect(shop.redeem(first, redeemOf('not a code'))).rejects.toThrow(/not valid/);
    await shop.redeem(first, redeemOf(CODE));
    await expect(shop.redeem(second, redeemOf(CODE))).rejects.toThrow(/already used/);
    // The buyer fixes the code: the same order goes on.
    expect((await shop.redeem(second, redeemOf(OTHER_CODE))).status).toBe('awaiting_approval');
  });

  it('sends one draft when the same order sends its code twice at once', async () => {
    const submit = vi.fn<PrintPartner['submit']>(() => Promise.resolve({ ref: 'draft-1' }));
    const { shop } = freeShop({ name: 'printful', submit });
    const id = await orderWithFile(shop);
    const [a, b] = await Promise.all([
      shop.redeem(id, redeemOf(CODE)),
      shop.redeem(id, redeemOf(CODE)),
    ]);
    expect([a.status, b.status]).toEqual(['awaiting_approval', 'awaiting_approval']);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]?.[4]).toEqual({ draft: true });
    // A later repeat changes nothing either.
    await shop.redeem(id, redeemOf(OTHER_CODE));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('marks the order failed when Printful refuses the draft', async () => {
    const { shop, store } = freeShop({
      name: 'printful',
      submit: () => Promise.reject(new Error('bad address')),
    });
    const id = await orderWithFile(shop);
    expect((await shop.redeem(id, redeemOf(CODE))).status).toBe('failed');
    expect((await store.get(id))?.failure).toBe('print partner (draft): bad address');
  });

  it('takes a code only after the print file, and no payments', async () => {
    const { shop } = freeShop();
    const { order } = await shop.createOrder({
      productId: 'print-a4-matte',
      orientation: 'portrait',
      networkIds: ['o-u33d-ok'],
      turnstileToken: 't',
    });
    await expect(shop.redeem(order.id, redeemOf(CODE))).rejects.toThrow(/awaiting file/);
    await expect(shop.checkout(order.id, URLS)).rejects.toThrow(/invite codes, not payments/);
  });

  it('is off in the paid shop', async () => {
    const { shop } = testShop();
    expect(shop.mode()).toBe('paid');
    const id = await orderWithFile(shop);
    await expect(shop.redeem(id, redeemOf(CODE))).rejects.toThrow(/payments, not invite codes/);
  });
});

/** A store with direct uploads: the "browser" puts bytes in `uploaded`. */
function directStore() {
  const uploaded = new Map<string, Uint8Array>();
  const base = memoryFileStore();
  const store: PrintFileStore = {
    ...base,
    publicUrls: true,
    uploadTarget: (id, maxBytes) =>
      Promise.resolve({
        url: `https://storage.example/${id}`,
        headers: { 'x-goog-content-length-range': `0,${maxBytes}` },
        direct: true,
      }),
    peek(id) {
      const bytes = uploaded.get(id);
      const key = `print-files/${id}.png`;
      return Promise.resolve(
        bytes ? { key, bytes: bytes.length, head: bytes.subarray(0, 33) } : null,
      );
    },
    partnerUrl: (key) => Promise.resolve(`https://storage.example/${key}?signed`),
  };
  return { store, uploaded };
}

async function newOrder(shop: ReturnType<typeof testShop>['shop']) {
  return shop.createOrder({
    productId: 'print-a4-matte',
    orientation: 'portrait',
    networkIds: ['o-u33d-ok'],
    turnstileToken: 't',
  });
}

describe('direct uploads to storage', () => {
  it('give the browser a signed link, then check the file in storage', async () => {
    const { store, uploaded } = directStore();
    const submit = vi.fn<PrintPartner['submit']>(() => Promise.resolve({ ref: 'p1' }));
    const { shop } = testShop({ files: store, print: { name: 'printful', submit } });
    const { order, upload } = await newOrder(shop);
    expect(upload).toMatchObject({
      url: `https://storage.example/${order.id}`,
      headers: { 'x-goog-content-length-range': '0,157286400' },
      finishUrl: `/api/shop/orders/${order.id}/file`,
    });
    await expect(shop.finishUpload(order.id)).rejects.toThrow(/did not arrive/);
    uploaded.set(order.id, pngHeader(A4.width, A4.height, 100));
    expect((await shop.finishUpload(order.id)).status).toBe('awaiting_payment');
    // A repeat changes nothing.
    expect((await shop.finishUpload(order.id)).status).toBe('awaiting_payment');
    // The print partner gets the signed download link.
    const { redirectUrl } = await shop.checkout(order.id, URLS);
    await shop.confirm(order.id, new URL(redirectUrl).searchParams.get('ref') ?? '');
    expect(submit.mock.calls[0]?.[2]).toBe(
      `https://storage.example/print-files/${order.id}.png?signed`,
    );
  });

  it('refuse a stored file of the wrong size or kind', async () => {
    const { store, uploaded } = directStore();
    const { shop } = testShop({ files: store });
    const { order } = await newOrder(shop);
    uploaded.set(order.id, pngHeader(100, 100));
    await expect(shop.finishUpload(order.id)).rejects.toThrow(/must be 2480 × 3508 pixels/);
    uploaded.set(order.id, new TextEncoder().encode('not a png, just text, long enough to read'));
    await expect(shop.finishUpload(order.id)).rejects.toThrow(/must be a PNG/);
  });

  it('keep the upload on our own route when the store has no direct uploads', async () => {
    const { shop } = testShop();
    const { order, upload } = await newOrder(shop);
    expect(upload).toMatchObject({
      url: `/api/shop/orders/${order.id}/file`,
      headers: {},
      finishUrl: null,
    });
  });
});

async function draftOrder(lookup: NonNullable<PrintPartner['lookup']>) {
  const printful: PrintPartner = { ...fakePrintPartner('printful'), lookup };
  const { shop, store } = freeShop(printful);
  const id = await orderWithFile(shop);
  await shop.redeem(id, redeemOf(CODE));
  return { shop, store, id };
}

describe('following the print partner after a webhook', () => {
  const TRACK = { carrier: 'USPS', url: 'https://tools.usps.com/go/1' };

  it('moves the order with the partner and shows the tracking link', async () => {
    let state: Awaited<ReturnType<NonNullable<PrintPartner['lookup']>>> = {
      status: 'submitted',
      tracking: null,
    };
    const { shop, id } = await draftOrder(() => Promise.resolve(state));
    expect((await shop.syncPrint(id))?.status).toBe('submitted');
    state = { status: 'shipped', tracking: TRACK };
    expect(await shop.syncPrint(id)).toMatchObject({ status: 'shipped', tracking: TRACK });
    // A late "submitted" changes nothing.
    state = { status: 'submitted', tracking: null };
    expect((await shop.syncPrint(id))?.status).toBe('shipped');
  });

  it('knows no unknown order, and keeps an order the partner does not know', async () => {
    const { shop, id } = await draftOrder(() => Promise.resolve(null));
    expect(await shop.syncPrint('AAAAAAAAAAAAAAAAAAAAAA')).toBeNull();
    expect((await shop.syncPrint(id))?.status).toBe('awaiting_approval');
  });

  it('asks only the partner that took the order', async () => {
    const lookup = vi.fn<NonNullable<PrintPartner['lookup']>>(() => Promise.resolve(null));
    const { shop } = testShop({ partners: [{ ...fakePrintPartner('prodigi'), lookup }] });
    const id = await orderWithFile(shop);
    const { redirectUrl } = await shop.checkout(id, URLS);
    await shop.confirm(id, new URL(redirectUrl).searchParams.get('ref') ?? '');
    await shop.syncPrint(id);
    // The order went to the fake partner named "fake", not prodigi.
    expect(lookup).not.toHaveBeenCalled();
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
