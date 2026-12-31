import { describe, expect, it, vi } from 'vitest';
import { productById } from './products';
import { FAKE_BUYER, fakePrintPartner, type PrintPartner } from './providers';
import { choosePartner, rankPartners, regionOf, routedPrintPartner } from './routing';
import type { Order } from './store';

const ORDER: Order = {
  id: 'order00000000000000001',
  status: 'paid',
  productId: 'print-a2-matte',
  orientation: 'portrait',
  networkIds: [],
  createdAt: '2026-12-31T00:00:00Z',
  updatedAt: '2026-12-31T00:00:00Z',
  file: null,
  payment: null,
  buyer: null,
  print: null,
  tracking: null,
  failure: null,
};
const A2 = productById('print-a2-matte');
const at = (country: string) => ({ ...FAKE_BUYER.address, country });

describe('regionOf', () => {
  it('groups EU countries and knows the single-country regions', () => {
    expect(regionOf('de')).toBe('EU');
    expect(regionOf('GB')).toBe('UK');
    expect(regionOf('JP')).toBe('JP');
    expect(regionOf('IL')).toBeNull();
  });
});

describe('choosing a partner', () => {
  it('prefers a partner that prints in the buyer region, ties going to the first', () => {
    expect(choosePartner('DE', 'print-a2-matte')).toEqual({
      partner: 'printful',
      reason: 'prints in EU',
    });
    // Japan: only Printful prints there.
    expect(choosePartner('JP', 'print-a2-matte', ['prodigi', 'printful'])?.partner).toBe(
      'printful',
    );
    expect(rankPartners('JP', 'print-a2-matte').map((c) => c.reason)).toEqual([
      'prints in JP',
      'does not print in JP',
    ]);
  });

  it('uses a partner that prints locally over one that does not', () => {
    // Without Printful, Prodigi prints in the UK.
    expect(choosePartner('GB', 'print-a1-matte', ['prodigi'])).toEqual({
      partner: 'prodigi',
      reason: 'prints in UK',
    });
  });

  it('ships from abroad where no partner prints (Israel)', () => {
    expect(choosePartner('IL', 'print-a4-matte')).toEqual({
      partner: 'printful',
      reason: 'ships from abroad',
    });
    expect(choosePartner('IL', 'print-a4-matte', [])).toBeNull();
  });
});

const no = (name: string): PrintPartner => ({
  name,
  submit: () => Promise.reject(new Error('no')),
});

describe('routedPrintPartner', () => {
  it('sends the order to the chosen partner and says which', async () => {
    const routed = routedPrintPartner({
      printful: fakePrintPartner('printful'),
      prodigi: fakePrintPartner('prodigi'),
    });
    expect(await routed.submit(ORDER, A2, 'url', at('FR'))).toEqual({
      ref: `printful-print-${ORDER.id}`,
      partner: 'printful',
    });
  });

  it('passes the order on to the next partner when the first refuses it', async () => {
    const log = vi.fn<(message: string) => void>();
    const broken: PrintPartner = {
      name: 'printful',
      submit: () => Promise.reject(new Error('down')),
    };
    const routed = routedPrintPartner(
      { printful: broken, prodigi: fakePrintPartner('prodigi') },
      log,
    );
    expect((await routed.submit(ORDER, A2, 'url', at('US'))).partner).toBe('prodigi');
    expect(log).toHaveBeenCalledWith(`order ${ORDER.id}: printful refused it (down)`);
  });

  it('fails with every refusal when no partner takes it', async () => {
    const routed = routedPrintPartner({ printful: no('printful'), prodigi: no('prodigi') });
    await expect(routed.submit(ORDER, A2, 'url', at('US'))).rejects.toThrow(
      'printful: no; prodigi: no',
    );
  });
});
