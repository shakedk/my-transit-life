// Two print partners, one choice per order (owner, 2026-12-31: "both, so we can select the best
// option per order according to needs and location"). The choice is made after payment, when the
// shipping address is known:
//   1. the partner must make the product;
//   2. a partner that prints in the buyer's region wins (faster, cheaper shipping, no customs);
//   3. a tie goes to the first partner in PARTNER_ORDER (Printful: its prices are public);
//   4. with no local partner, the first that makes the product (both ship worldwide);
//   5. when the chosen partner refuses the order (down, out of stock, a bad address for it), the
//      next partner that makes the product gets it.
// The facts are from the partners' pages (docs/v2/SHOP.md, 2026-12-30). Prodigi's exact A-sizes
// are not confirmed yet: check them with its catalogue API before launch.

import type { ProductId } from '@/shop/order';
import type { PrintPartner } from './providers';
import type { Address } from './store';

export const PARTNER_NAMES = ['printful', 'prodigi'] as const;
export type PartnerName = (typeof PARTNER_NAMES)[number];

/** Where printing happens. A country outside every region has no local partner. */
export type Region = 'US' | 'CA' | 'EU' | 'UK' | 'AU' | 'JP';

export interface PartnerFacts {
  /** The products it makes. */
  products: readonly ProductId[];
  /** The regions it prints in. */
  regions: readonly Region[];
}

export const PARTNER_FACTS: Readonly<Record<PartnerName, PartnerFacts>> = {
  // Printful: US, EU (Latvia, Spain), UK, Canada, Japan, Australia. Posters 21×30 (≈A4), A2, A1.
  printful: {
    products: ['print-a4-matte', 'print-a2-matte', 'print-a1-matte'],
    regions: ['US', 'CA', 'EU', 'UK', 'AU', 'JP'],
  },
  // Prodigi: UK, EU, US, Canada, Australia. Fine-art papers; A-sizes to confirm.
  prodigi: {
    products: ['print-a4-matte', 'print-a2-matte', 'print-a1-matte'],
    regions: ['UK', 'EU', 'US', 'CA', 'AU'],
  },
};

/** Ties go to the first. */
export const PARTNER_ORDER: readonly PartnerName[] = ['printful', 'prodigi'];

/** EU member states (ISO 3166-1 alpha-2). */
const EU = new Set([
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
]);

const SINGLE: Readonly<Record<string, Region>> = {
  US: 'US',
  CA: 'CA',
  GB: 'UK',
  AU: 'AU',
  JP: 'JP',
};

/** The printing region of a country, or null (Israel, for example). */
export function regionOf(country: string): Region | null {
  const code = country.trim().toUpperCase();
  if (EU.has(code)) return 'EU';
  return SINGLE[code] ?? null;
}

export interface PartnerChoice {
  partner: PartnerName;
  /** Why, for the owner's order record. */
  reason: string;
}

/** The partners for one order, best first (see the top); empty when none makes the product. */
export function rankPartners(
  country: string,
  productId: ProductId,
  available: readonly PartnerName[] = PARTNER_ORDER,
): PartnerChoice[] {
  const makers = PARTNER_ORDER.filter(
    (name) => available.includes(name) && PARTNER_FACTS[name].products.includes(productId),
  );
  const region = regionOf(country);
  const prints = (name: PartnerName) =>
    region !== null && PARTNER_FACTS[name].regions.includes(region);
  return [...makers.filter(prints), ...makers.filter((name) => !prints(name))].map((partner) => ({
    partner,
    reason: prints(partner)
      ? `prints in ${region ?? ''}`
      : region
        ? `does not print in ${region}`
        : 'ships from abroad',
  }));
}

/** The best partner for one order, or null when no partner makes the product. */
export function choosePartner(
  country: string,
  productId: ProductId,
  available: readonly PartnerName[] = PARTNER_ORDER,
): PartnerChoice | null {
  return rankPartners(country, productId, available)[0] ?? null;
}

/** A print partner that sends each order to the best partner, and on to the next on a refusal. */
export function routedPrintPartner(
  partners: Readonly<Partial<Record<PartnerName, PrintPartner>>>,
  log: (message: string) => void = () => undefined,
): PrintPartner {
  const available = PARTNER_ORDER.filter((name) => partners[name]);
  return {
    name: 'routed',
    async submit(order, product, fileUrl, address: Address, options) {
      const ranked = rankPartners(address.country, product.id, available);
      if (ranked.length === 0) throw new Error(`No print partner makes ${product.id}`);
      const refusals: string[] = [];
      for (const choice of ranked) {
        const partner = partners[choice.partner];
        if (!partner) continue;
        try {
          // One partner after another, on purpose: only one may take the order.
          // oxlint-disable-next-line no-await-in-loop
          const { ref } = await partner.submit(order, product, fileUrl, address, options);
          return { ref, partner: choice.partner };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          refusals.push(`${choice.partner}: ${message}`);
          log(`order ${order.id}: ${choice.partner} refused it (${message})`);
        }
      }
      throw new Error(refusals.join('; '));
    },
  };
}
