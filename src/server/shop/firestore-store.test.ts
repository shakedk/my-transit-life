import { describe, expect, it, vi } from 'vitest';
import { firestoreOrderStore, ORDERS_COLLECTION } from './firestore-store';
import { fakeFirestore } from './firestore-testing';
import { firestoreInviteStore, hashInviteCode, INVITES_COLLECTION } from './invites';
import { fakePrintPartner, type PrintPartner } from './providers';
import { printPixels } from './service';
import type { Order } from './store';
import { pngHeader, TEST_ADDRESS, testShop } from './testing';

const NOW = new Date('2026-12-31T12:00:00Z');
const ORDER: Order = {
  id: 'order00000000000000001',
  status: 'awaiting_file',
  productId: 'print-a4-matte',
  orientation: 'portrait',
  networkIds: ['o-u33d-ok'],
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  file: null,
  payment: null,
  buyer: null,
  print: null,
  tracking: null,
  failure: null,
};

describe('the Firestore order store', () => {
  it('keeps an order as a plain document, once, and reads it back checked', async () => {
    const db = fakeFirestore();
    const store = firestoreOrderStore(db);
    await store.create(ORDER);
    expect(db.docs.get(`${ORDERS_COLLECTION}/${ORDER.id}`)).toEqual(ORDER);
    expect(await store.get(ORDER.id)).toEqual(ORDER);
    expect(await store.get('none')).toBeNull();
    await expect(store.create(ORDER)).rejects.toThrow(/ALREADY_EXISTS/u);
  });

  it('changes an order in a transaction, and keeps it when the change says no', async () => {
    const store = firestoreOrderStore(fakeFirestore());
    await store.create(ORDER);
    const moved = await store.update(ORDER.id, (o) => ({ ...o, status: 'awaiting_payment' }));
    expect(moved?.status).toBe('awaiting_payment');
    expect((await store.update(ORDER.id, () => null))?.status).toBe('awaiting_payment');
    expect(await store.update('none', (o) => o)).toBeNull();
  });

  it('refuses a damaged document instead of guessing', async () => {
    const db = fakeFirestore();
    db.docs.set(`${ORDERS_COLLECTION}/bad`, { id: 'bad', status: 'lost' });
    await expect(firestoreOrderStore(db).get('bad')).rejects.toThrow(/order record/u);
  });
});

describe('the shop on Firestore', () => {
  const A4 = printPixels({ productId: 'print-a4-matte', orientation: 'portrait' });
  const CODE = '7KQ2-M9XD-4TRB';

  async function freeShopOn(db: ReturnType<typeof fakeFirestore>, print: PrintPartner) {
    const invites = firestoreInviteStore(db);
    await invites.add([hashInviteCode(CODE) ?? ''], NOW);
    const { shop } = testShop({ store: firestoreOrderStore(db), free: { invites, print } });
    const { order } = await shop.createOrder({
      productId: 'print-a4-matte',
      orientation: 'portrait',
      networkIds: ['o-u33d-ok'],
      turnstileToken: 't',
    });
    await shop.attachFile(order.id, pngHeader(A4.width, A4.height));
    return { shop, id: order.id };
  }

  it('runs a free order to a draft', async () => {
    const db = fakeFirestore();
    const { shop, id } = await freeShopOn(db, fakePrintPartner('printful'));
    const done = await shop.redeem(id, {
      code: CODE,
      email: 'a@example.com',
      address: TEST_ADDRESS,
    });
    expect(done.status).toBe('awaiting_approval');
    expect(db.docs.get(`${ORDERS_COLLECTION}/${id}`)?.['print']).toEqual({
      partner: 'printful',
      ref: `printful-draft-${id}`,
    });
  });

  it('sends no draft when a retried transaction finds the order already moved', async () => {
    const db = fakeFirestore();
    const submit = vi.fn<PrintPartner['submit']>(() => Promise.resolve({ ref: 'd1' }));
    const { shop, id } = await freeShopOn(db, { name: 'printful', submit });
    // Another request moves the order between this request's first attempt and its retry.
    const key = `${ORDERS_COLLECTION}/${id}`;
    let moves = 0;
    db.beforeCommit = (attempt, writes) => {
      if (attempt !== 1 || !writes.includes(key) || (moves += 1) > 1) return false;
      db.docs.set(key, { ...db.docs.get(key), status: 'awaiting_approval' });
      return true;
    };
    const order = await shop.redeem(id, {
      code: CODE,
      email: 'a@example.com',
      address: TEST_ADDRESS,
    });
    expect(order.status).toBe('awaiting_approval');
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('the Firestore invite store', () => {
  const hash = hashInviteCode('7KQ2-M9XD-4TRB') ?? '';

  it('gives each code to one order, lets that order send it again, and skips known codes', async () => {
    const db = fakeFirestore();
    const store = firestoreInviteStore(db);
    expect(await store.redeem(hash, 'order-a', NOW)).toBe('unknown');
    await store.add([hash, hash], NOW);
    await store.add([hash], new Date('2027-01-05T00:00:00Z'));
    expect(db.docs.get(`${INVITES_COLLECTION}/${hash}`)).toEqual({
      hash,
      createdAt: NOW.toISOString(),
      usedBy: null,
      usedAt: null,
    });
    expect(await store.redeem(hash, 'order-a', NOW)).toBe('ok');
    expect(await store.redeem(hash, 'order-a', NOW)).toBe('ok');
    expect(await store.redeem(hash, 'order-b', NOW)).toBe('used');
    expect(db.docs.get(`${INVITES_COLLECTION}/${hash}`)?.['usedBy']).toBe('order-a');
  });

  it('gives a code to only one of two orders that send it at the same moment', async () => {
    const store = firestoreInviteStore(fakeFirestore());
    await store.add([hash], NOW);
    const results = await Promise.all([
      store.redeem(hash, 'order-a', NOW),
      store.redeem(hash, 'order-b', NOW),
    ]);
    expect(results.toSorted()).toEqual(['ok', 'used']);
  });

  it('refuses a damaged invite document', async () => {
    const db = fakeFirestore();
    db.docs.set(`${INVITES_COLLECTION}/${hash}`, { hash, usedBy: 7 });
    await expect(firestoreInviteStore(db).redeem(hash, 'a', NOW)).rejects.toThrow(/invite record/u);
  });
});
