import { describe, expect, it } from 'vitest';
import type { Order } from './store';
import { followPartner, webhookHint, webhookSecretMatches } from './webhook';

const SECRET = 'a'.repeat(32);
const NOW = new Date('2027-01-02T10:00:00Z');
const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const ORDER: Order = {
  id: ID,
  status: 'awaiting_approval',
  productId: 'print-a4-matte',
  orientation: 'portrait',
  networkIds: ['o-u33d-ok'],
  createdAt: '2026-12-31T12:00:00Z',
  updatedAt: '2026-12-31T12:00:00Z',
  file: null,
  payment: { provider: 'invite', ref: 'h' },
  buyer: null,
  print: { partner: 'printful', ref: '1' },
  tracking: null,
  failure: null,
};
const TRACK = { carrier: 'USPS', url: 'https://tools.usps.com/x' };

describe('the webhook secret', () => {
  it('matches only the exact secret, and never a short or missing one', () => {
    expect(webhookSecretMatches(SECRET, SECRET)).toBe(true);
    expect(webhookSecretMatches(`${SECRET}x`, SECRET)).toBe(false);
    expect(webhookSecretMatches('b'.repeat(32), SECRET)).toBe(false);
    expect(webhookSecretMatches(null, SECRET)).toBe(false);
    expect(webhookSecretMatches('short', 'short')).toBe(false);
    expect(webhookSecretMatches(SECRET, undefined)).toBe(false);
  });
});

const body = (external: unknown) => ({
  type: 'order_updated',
  data: { order: { external_id: external } },
});

describe('the webhook body', () => {
  it('names our order only through a tl- external id', () => {
    expect(webhookHint(body(`tl-${ID}`))).toEqual({ type: 'order_updated', orderId: ID });
    expect(webhookHint(body(ID))).toEqual({ type: 'order_updated', orderId: null });
    expect(webhookHint(body('tl-../../x'))).toEqual({ type: 'order_updated', orderId: null });
    expect(webhookHint({ type: 'stock_updated', data: {} })?.orderId).toBeNull();
    expect(webhookHint('nope')).toBeNull();
  });
});

describe('following the partner', () => {
  it('moves an approved draft to the printer, and a shipped one on with tracking', () => {
    expect(followPartner(ORDER, { status: 'submitted', tracking: null }, NOW)).toMatchObject({
      status: 'submitted',
      updatedAt: NOW.toISOString(),
    });
    // A missed webhook: from the draft straight to shipped, through submitted.
    expect(followPartner(ORDER, { status: 'shipped', tracking: TRACK }, NOW)).toMatchObject({
      status: 'shipped',
      tracking: TRACK,
    });
  });

  it('marks canceled and failed orders, with a note for the owner', () => {
    expect(followPartner(ORDER, { status: 'cancelled', tracking: null }, NOW)?.status).toBe(
      'cancelled',
    );
    expect(followPartner(ORDER, { status: 'failed', tracking: null }, NOW)).toMatchObject({
      status: 'failed',
      failure: 'print partner: the order failed there',
    });
  });

  it('never goes back, and changes nothing on a repeat', () => {
    const shipped: Order = { ...ORDER, status: 'shipped', tracking: TRACK };
    expect(followPartner(shipped, { status: 'submitted', tracking: null }, NOW)).toBeNull();
    expect(followPartner(shipped, { status: 'shipped', tracking: TRACK }, NOW)).toBeNull();
    expect(followPartner(ORDER, { status: 'awaiting_approval', tracking: null }, NOW)).toBeNull();
    const cancelled: Order = { ...ORDER, status: 'cancelled' };
    expect(followPartner(cancelled, { status: 'shipped', tracking: TRACK }, NOW)).toBeNull();
  });

  it('takes a new tracking link for a shipped order', () => {
    const shipped: Order = { ...ORDER, status: 'shipped', tracking: TRACK };
    const other = { carrier: 'DHL', url: 'https://dhl.example/1' };
    expect(followPartner(shipped, { status: 'shipped', tracking: other }, NOW)?.tracking).toEqual(
      other,
    );
  });
});
