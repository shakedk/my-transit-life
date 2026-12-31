// Test helpers for the shop: a PNG header of any size (the server reads only the header), and
// a shop service with fake parts.

import type { SaleUse } from '@/domain/network';
import type { Address } from '@/shop/address';
import { memoryFileStore } from './files';
import { fakePaymentProvider, fakePrintPartner, type PrintPartner } from './providers';
import { createShopService, type ShopDeps } from './service';
import { memoryOrderStore } from './store';
import { NO_TURNSTILE } from './turnstile';

/** A PNG signature and IHDR chunk for this size: enough for pngSize, not a viewable image. */
export function pngHeader(width: number, height: number, extraBytes = 0): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33 + extraBytes);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

/** Systems by id for the license check: `ok` is allowed, `nc` forbidden, others unknown. */
export const TEST_SYSTEMS: Readonly<Record<string, { name: string; saleUse?: SaleUse }>> = {
  'o-u33d-ok': { name: 'Open Metro', saleUse: 'allowed' },
  'o-u33d-nc': { name: 'Closed Metro', saleUse: 'forbidden' },
  'o-u33d-unk': { name: 'Quiet Metro', saleUse: 'unknown' },
};

export function testShop(overrides: Partial<ShopDeps> & { print?: PrintPartner } = {}) {
  const store = overrides.store ?? memoryOrderStore();
  const files = overrides.files ?? memoryFileStore();
  let n = 0;
  const shop = createShopService({
    store,
    files,
    payment: fakePaymentProvider(),
    print: fakePrintPartner(),
    turnstile: NO_TURNSTILE,
    systems: (id) => {
      const system = TEST_SYSTEMS[id];
      return system ? Promise.resolve(system) : Promise.reject(new Error('no such system'));
    },
    uploadUrl: (id) => `/api/shop/orders/${id}/file`,
    now: () => new Date('2026-12-30T12:00:00Z'),
    newId: () => `order${String((n += 1)).padStart(17, '0')}`,
    log: () => undefined,
    ...overrides,
  });
  return { shop, store, files };
}

/** A checked address for free-phase tests (an Israeli one: no state, no partner region). */
export const TEST_ADDRESS: Address = {
  name: 'Free Buyer',
  line1: '1 Example Street',
  line2: null,
  city: 'Tel Aviv',
  state: null,
  postalCode: '6100000',
  country: 'IL',
};
