import { describe, expect, it, vi } from 'vitest';
import { PRODUCT_IDS } from '@/shop/order';
import { productById } from './products';
import {
  PRINTFUL_VARIANTS,
  printfulPartner,
  printfulRecipient,
  printfulState,
  printfulStatus,
} from './printful';
import type { Order } from './store';
import { TEST_ADDRESS } from './testing';

const ORDER: Order = {
  id: 'order00000000000000001',
  status: 'awaiting_approval',
  productId: 'print-a2-matte',
  orientation: 'portrait',
  networkIds: ['o-u33d-ok'],
  createdAt: '2026-12-31T12:00:00Z',
  updatedAt: '2026-12-31T12:00:00Z',
  file: null,
  payment: null,
  buyer: { email: 'free@example.com', address: TEST_ADDRESS },
  print: null,
  tracking: null,
  failure: null,
};
const A2 = productById('print-a2-matte');
const FILE = 'https://storage.example/print-files/order.png?sig=1';

const reply = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

function fakeFetch(...answers: (() => Promise<Response>)[]) {
  const queue = [...answers];
  return vi.fn<typeof fetch>(() => (queue.shift() ?? (() => reply(500, {})))());
}

function bodyOf(call: Parameters<typeof fetch> | undefined): unknown {
  const body = call?.[1]?.body;
  if (typeof body !== 'string') throw new Error('The request has no JSON body');
  return JSON.parse(body);
}

describe('the Printful partner', () => {
  it('sends a draft with our file, the variant for the size, and the recipient', async () => {
    const fetch = fakeFetch(() => reply(200, { code: 200, result: { id: 123, status: 'draft' } }));
    const partner = printfulPartner({ token: 'secret-token', fetch });
    const result = await partner.submit(ORDER, A2, FILE, TEST_ADDRESS, { draft: true });
    expect(result).toEqual({ ref: '123' });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://api.printful.com/orders?confirm=false');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ authorization: 'Bearer secret-token' });
    expect(bodyOf(fetch.mock.calls[0])).toEqual({
      external_id: `tl-${ORDER.id}`,
      shipping: 'STANDARD',
      recipient: {
        name: 'Free Buyer',
        address1: '1 Example Street',
        city: 'Tel Aviv',
        country_code: 'IL',
        zip: '6100000',
        email: 'free@example.com',
      },
      items: [
        {
          external_id: `tl-${ORDER.id}`,
          variant_id: 19516,
          quantity: 1,
          name: A2.label,
          files: [{ type: 'default', url: FILE }],
        },
      ],
    });
  });

  it('confirms a paid order at once', async () => {
    const fetch = fakeFetch(() => reply(200, { result: { id: 9, status: 'pending' } }));
    await printfulPartner({ token: 't', fetch }).submit(ORDER, A2, FILE, TEST_ADDRESS);
    expect(fetch.mock.calls[0]?.[0]).toBe('https://api.printful.com/orders?confirm=true');
  });

  it("refuses with Printful's own words", async () => {
    const fetch = fakeFetch(() =>
      reply(400, {
        code: 400,
        result: 'Invalid zip',
        error: { reason: 'BadRequest', message: 'Recipient: invalid zip code' },
      }),
    );
    await expect(
      printfulPartner({ token: 't', fetch }).submit(ORDER, A2, FILE, TEST_ADDRESS, { draft: true }),
    ).rejects.toThrow('Printful 400: Recipient: invalid zip code');
    const down = fakeFetch(() => Promise.resolve(new Response('<html>', { status: 502 })));
    await expect(
      printfulPartner({ token: 't', fetch: down }).submit(ORDER, A2, FILE, TEST_ADDRESS),
    ).rejects.toThrow('Printful 502: no message');
  });

  it('finds the first draft when a retry repeats the order', async () => {
    const fetch = fakeFetch(
      () => reply(400, { error: { message: 'Order with this External ID already exists' } }),
      () => reply(200, { result: { id: 77, status: 'draft' } }),
    );
    const result = await printfulPartner({ token: 't', fetch }).submit(
      ORDER,
      A2,
      FILE,
      TEST_ADDRESS,
      {
        draft: true,
      },
    );
    expect(result).toEqual({ ref: '77' });
    expect(fetch.mock.calls[1]?.[0]).toBe(`https://api.printful.com/orders/@tl-${ORDER.id}`);
  });

  it('has a variant for every product', () => {
    for (const id of PRODUCT_IDS) expect(PRINTFUL_VARIANTS[id]).toBeGreaterThan(0);
  });
});

describe('reading a Printful order back', () => {
  it('maps its status and takes the first https tracking link', async () => {
    const fetch = fakeFetch(() =>
      reply(200, {
        result: {
          status: 'fulfilled',
          shipments: [
            { carrier: 'X', tracking_url: 'http://insecure.example' },
            { carrier: 'USPS', tracking_url: 'https://tools.usps.com/go/1' },
          ],
        },
      }),
    );
    const state = await printfulPartner({ token: 't', fetch }).lookup?.(ORDER.id);
    expect(state).toEqual({
      status: 'shipped',
      tracking: { carrier: 'USPS', url: 'https://tools.usps.com/go/1' },
    });
    expect(fetch.mock.calls[0]?.[0]).toBe(`https://api.printful.com/orders/@tl-${ORDER.id}`);
  });

  it('knows no order on a 404, and refuses statuses it does not know', async () => {
    const missing = fakeFetch(() => reply(404, { code: 404, result: 'Not found' }));
    expect(await printfulPartner({ token: 't', fetch: missing }).lookup?.(ORDER.id)).toBeNull();
    const odd = fakeFetch(() => reply(200, { result: { status: 'teleported' } }));
    await expect(printfulPartner({ token: 't', fetch: odd }).lookup?.(ORDER.id)).rejects.toThrow(
      /unknown order status teleported/u,
    );
  });

  it('maps every Printful status', () => {
    expect(
      [
        'draft',
        'pending',
        'inprocess',
        'onhold',
        'partial',
        'fulfilled',
        'canceled',
        'archived',
        'failed',
        'x',
      ].map(printfulStatus),
    ).toEqual([
      'awaiting_approval',
      'submitted',
      'submitted',
      'submitted',
      'submitted',
      'shipped',
      'cancelled',
      'cancelled',
      'failed',
      null,
    ]);
  });
});

describe('the Printful recipient', () => {
  it('uses state codes in the US, Canada and Australia, and names elsewhere', () => {
    expect(printfulState('US', 'New York')).toEqual({ state_code: 'NY' });
    expect(printfulState('US', ' ny ')).toEqual({ state_code: 'NY' });
    expect(printfulState('CA', 'Québec')).toEqual({ state_code: 'QC' });
    expect(printfulState('AU', 'new  south wales')).toEqual({ state_code: 'NSW' });
    expect(printfulState('US', 'Atlantis')).toEqual({ state_name: 'Atlantis' });
    expect(printfulState('GB', 'Greater London')).toEqual({ state_name: 'Greater London' });
    expect(printfulState('IL', null)).toEqual({});
  });

  it('leaves out empty lines', () => {
    const recipient = printfulRecipient(
      { ...TEST_ADDRESS, line2: 'Flat 2', postalCode: null },
      null,
    );
    expect(recipient).toEqual({
      name: 'Free Buyer',
      address1: '1 Example Street',
      address2: 'Flat 2',
      city: 'Tel Aviv',
      country_code: 'IL',
    });
  });
});
