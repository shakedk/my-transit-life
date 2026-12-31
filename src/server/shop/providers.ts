// The payment provider and the print partner, as the shop service sees them. Real adapters
// (PayPal, Printful, …) come after the owner picks them (docs/v2/SHOP.md); until then the fake
// ones below let the whole flow run in development and tests. Nothing here takes money.

import type { Product } from '@/shop/order';
import type { Address, Order } from './store';

export interface CheckoutUrls {
  /** Where the provider sends the buyer after paying (our order page). */
  returnUrl: string;
  /** Where it sends the buyer who gives up. */
  cancelUrl: string;
}

export interface PaymentProvider {
  readonly name: string;
  /** Starts a payment for the order's price; the buyer pays on the provider's page. */
  createCheckout(
    order: Order,
    product: Product,
    urls: CheckoutUrls,
  ): Promise<{ ref: string; redirectUrl: string }>;
  /**
   * Asks the provider about a payment (after the buyer returns, or a webhook): `paid` with the
   * buyer's email and shipping address, or not (yet). Must be safe to call twice.
   */
  confirm(ref: string): Promise<{ paid: true; email: string; address: Address } | { paid: false }>;
}

export interface SubmitOptions {
  /**
   * A draft: the partner keeps the order but does not print or charge until the owner confirms
   * it in the partner's dashboard (the free phase's approval step; Printful has drafts).
   */
  draft?: boolean;
}

/** Where an order is at the print partner, as our statuses (webhook.ts maps them). */
export interface PartnerOrderState {
  /**
   * `awaiting_approval`: still a draft. `submitted`: confirmed, being made. `shipped`: sent.
   * `cancelled`: canceled or deleted. `failed`: the partner could not make it.
   */
  status: 'awaiting_approval' | 'submitted' | 'shipped' | 'cancelled' | 'failed';
  tracking: { carrier: string; url: string } | null;
}

export interface PrintPartner {
  readonly name: string;
  /**
   * Reads an order back from the partner (after a webhook: never trust its body), or null when
   * the partner has no such order. Partners that cannot be asked leave it out.
   */
  lookup?(orderId: string): Promise<PartnerOrderState | null>;
  /**
   * Orders the print; returns the partner's order reference, and the partner that took it when
   * this one chose among several (routing.ts).
   */
  submit(
    order: Order,
    product: Product,
    fileUrl: string,
    address: Address,
    options?: SubmitOptions,
  ): Promise<{ ref: string; partner?: string }>;
}

/** A test buyer: the fake provider "collects" this address. */
export const FAKE_BUYER: { email: string; address: Address } = {
  email: 'buyer@example.com',
  address: {
    name: 'Test Buyer',
    line1: '1 Example Street',
    line2: null,
    city: 'Berlin',
    state: null,
    postalCode: '10115',
    country: 'DE',
  },
};

/**
 * A payment provider that "pays" at once: its checkout page is our own order page with a
 * reference, and any reference it made counts as paid.
 */
export function fakePaymentProvider(): PaymentProvider {
  const made = new Set<string>();
  return {
    name: 'fake',
    createCheckout(order, _product, urls) {
      const ref = `fake-pay-${order.id}`;
      made.add(ref);
      const url = new URL(urls.returnUrl);
      url.searchParams.set('ref', ref);
      return Promise.resolve({ ref, redirectUrl: url.toString() });
    },
    confirm(ref) {
      return Promise.resolve(made.has(ref) ? { paid: true, ...FAKE_BUYER } : { paid: false });
    },
  };
}

/** A print partner that accepts every order and prints nothing. */
export function fakePrintPartner(name = 'fake'): PrintPartner {
  return {
    name,
    submit(order, _product, _fileUrl, _address, options) {
      return Promise.resolve({ ref: `${name}-${options?.draft ? 'draft' : 'print'}-${order.id}` });
    },
  };
}
