// One real draft at Printful, deleted at the end (the owner's OK, 2026-12-31). Skipped unless
// PRINTFUL_LIVE=1 and PRINTFUL_API_TOKEN are set. A draft is never charged or printed.
import { describe, expect, it } from 'vitest';
import { productById } from './products';
import { deletePrintfulDraft, printfulPartner } from './printful';
import type { Order } from './store';

const token = process.env['PRINTFUL_API_TOKEN'];
const live = process.env['PRINTFUL_LIVE'] === '1' && Boolean(token);

/** A public-domain image: enough for a draft (a real order uses our print file). */
const TEST_IMAGE =
  'https://upload.wikimedia.org/wikipedia/commons/4/47/PNG_transparency_demonstration_1.png';

describe.skipIf(!live)('Printful (live)', () => {
  it('makes a draft for an A2 poster and deletes it', async () => {
    const options = { token: token ?? '' };
    const order: Order = {
      id: `live-test-${Date.now().toString(36)}`,
      status: 'awaiting_approval',
      productId: 'print-a2-matte',
      orientation: 'portrait',
      networkIds: ['o-u33d-ok'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      file: null,
      payment: null,
      buyer: {
        email: 'transitlifeco@gmail.com',
        address: {
          name: 'Live Test (delete me)',
          line1: '11025 Westlake Dr',
          line2: null,
          city: 'Charlotte',
          state: 'North Carolina',
          postalCode: '28273',
          country: 'US',
        },
      },
      print: null,
      tracking: null,
      failure: null,
    };
    const partner = printfulPartner(options);
    const product = productById('print-a2-matte');
    const address = order.buyer?.address;
    if (!address) throw new Error('no address');
    const { ref } = await partner.submit(order, product, TEST_IMAGE, address, { draft: true });
    let again: string | null = null;
    try {
      expect(ref).toMatch(/^[0-9]+$/u);
      // A retry finds the same draft.
      again = (await partner.submit(order, product, TEST_IMAGE, address, { draft: true })).ref;
      expect(again).toBe(ref);
    } finally {
      await deletePrintfulDraft(options, ref);
      // Never leave a second draft behind, even when the retry check fails.
      if (again && again !== ref) await deletePrintfulDraft(options, again);
    }
  }, 60_000);
});
