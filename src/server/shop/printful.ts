// The Printful print partner (API v1, https://developers.printful.com/docs/). One call per order:
// POST /orders with our print file's URL. A draft (`confirm=false`) is kept but not charged or
// printed until the owner confirms it in Printful's dashboard (the free phase's approval step);
// a paid order is confirmed at once. The token is a private token for one store (the "Transit
// Life" manual/API store) with order, file and webhook scopes, so no store id header is needed.
//
// A repeat of the same order (a retry after a timeout) finds the first one by its external id
// instead of making a second.

import { z } from 'zod';
import type { ProductId } from '@/shop/order';
import type { PartnerOrderState, PrintPartner } from './providers';
import type { Address } from './store';

export const PRINTFUL_API = 'https://api.printful.com';

/**
 * Our products as Printful variants: "Enhanced Matte Paper Poster (cm)", catalog product 268
 * (read 2026-12-31). Print prices before shipping: 21×30 $8.25, A2 $12.95, A1 $17.95. The A2 and A1
 * print files are exactly our A2 and A1 at 300 dpi. 21×30 cm is 3 mm longer than A4: Printful
 * scales our A4 file to cover it (about 1% larger, about 1 mm trimmed from each long side).
 */
export const PRINTFUL_VARIANTS: Readonly<Record<ProductId, number>> = {
  'print-a4-matte': 8947,
  'print-a2-matte': 19516,
  'print-a1-matte': 19515,
};

/** US states, Canadian provinces and Australian states by name: Printful needs their codes. */
const STATE_CODES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  US: {
    alabama: 'AL',
    alaska: 'AK',
    arizona: 'AZ',
    arkansas: 'AR',
    california: 'CA',
    colorado: 'CO',
    connecticut: 'CT',
    delaware: 'DE',
    'district of columbia': 'DC',
    florida: 'FL',
    georgia: 'GA',
    hawaii: 'HI',
    idaho: 'ID',
    illinois: 'IL',
    indiana: 'IN',
    iowa: 'IA',
    kansas: 'KS',
    kentucky: 'KY',
    louisiana: 'LA',
    maine: 'ME',
    maryland: 'MD',
    massachusetts: 'MA',
    michigan: 'MI',
    minnesota: 'MN',
    mississippi: 'MS',
    missouri: 'MO',
    montana: 'MT',
    nebraska: 'NE',
    nevada: 'NV',
    'new hampshire': 'NH',
    'new jersey': 'NJ',
    'new mexico': 'NM',
    'new york': 'NY',
    'north carolina': 'NC',
    'north dakota': 'ND',
    ohio: 'OH',
    oklahoma: 'OK',
    oregon: 'OR',
    pennsylvania: 'PA',
    'rhode island': 'RI',
    'south carolina': 'SC',
    'south dakota': 'SD',
    tennessee: 'TN',
    texas: 'TX',
    utah: 'UT',
    vermont: 'VT',
    virginia: 'VA',
    washington: 'WA',
    'west virginia': 'WV',
    wisconsin: 'WI',
    wyoming: 'WY',
  },
  CA: {
    alberta: 'AB',
    'british columbia': 'BC',
    manitoba: 'MB',
    'new brunswick': 'NB',
    'newfoundland and labrador': 'NL',
    'northwest territories': 'NT',
    'nova scotia': 'NS',
    nunavut: 'NU',
    ontario: 'ON',
    'prince edward island': 'PE',
    quebec: 'QC',
    québec: 'QC',
    saskatchewan: 'SK',
    yukon: 'YT',
  },
  AU: {
    'australian capital territory': 'ACT',
    'new south wales': 'NSW',
    'northern territory': 'NT',
    queensland: 'QLD',
    'south australia': 'SA',
    tasmania: 'TAS',
    victoria: 'VIC',
    'western australia': 'WA',
  },
};

/** The state as Printful wants it: a code where it needs one (US, CA, AU), else the name. */
export function printfulState(
  country: string,
  state: string | null,
): { state_code?: string; state_name?: string } {
  if (!state) return {};
  const codes = STATE_CODES[country];
  if (!codes) return { state_name: state };
  const upper = state.trim().toUpperCase();
  if (Object.values(codes).includes(upper)) return { state_code: upper };
  const code = codes[state.trim().toLowerCase().replaceAll(/\s+/gu, ' ')];
  return code ? { state_code: code } : { state_name: state };
}

/** Printful's recipient for our address and the buyer's email. */
export function printfulRecipient(address: Address, email: string | null) {
  return {
    name: address.name,
    address1: address.line1,
    ...(address.line2 ? { address2: address.line2 } : {}),
    city: address.city,
    ...printfulState(address.country, address.state),
    country_code: address.country,
    ...(address.postalCode ? { zip: address.postalCode } : {}),
    ...(email ? { email } : {}),
  };
}

const okSchema = z.object({ result: z.object({ id: z.number(), status: z.string() }) });

const orderStateSchema = z.object({
  result: z.object({
    status: z.string(),
    shipments: z
      .array(
        z.object({
          carrier: z.string().nullish(),
          service: z.string().nullish(),
          tracking_url: z.string().nullish(),
        }),
      )
      .nullish(),
  }),
});

/**
 * Printful's order status as ours. draft → awaiting_approval; pending, inprocess, onhold, partial
 * → submitted; fulfilled → shipped; canceled, archived → cancelled; failed → failed.
 */
export function printfulStatus(status: string): PartnerOrderState['status'] | null {
  switch (status) {
    case 'draft':
      return 'awaiting_approval';
    case 'pending':
    case 'inprocess':
    case 'onhold':
    case 'partial':
      return 'submitted';
    case 'fulfilled':
      return 'shipped';
    case 'canceled':
    case 'archived':
      return 'cancelled';
    case 'failed':
      return 'failed';
    default:
      return null;
  }
}

/** The first shipment with an https tracking link, as our tracking. */
function trackingOf(
  shipments: NonNullable<z.infer<typeof orderStateSchema>['result']['shipments']>,
): PartnerOrderState['tracking'] {
  for (const shipment of shipments) {
    const url = shipment.tracking_url;
    if (!url || !url.startsWith('https://') || url.length > 500) continue;
    const carrier = (shipment.carrier || shipment.service || 'Carrier').slice(0, 80);
    return { carrier, url };
  }
  return null;
}
const errorSchema = z.object({
  code: z.number().optional(),
  result: z.unknown().optional(),
  error: z.object({ reason: z.string().optional(), message: z.string() }).optional(),
});

/** Printful's own words, for the owner's order record (never shown to the buyer). */
async function problem(response: Response): Promise<string> {
  const body = errorSchema.safeParse(await response.json().catch(() => null));
  const message =
    (body.success &&
      (body.data.error?.message ??
        (typeof body.data.result === 'string' ? body.data.result : null))) ||
    'no message';
  return `Printful ${response.status}: ${message}`;
}

export interface PrintfulOptions {
  token: string;
  fetch?: typeof fetch;
  /** Most time for one call. */
  timeoutMs?: number;
}

/**
 * Our order's id as Printful's external id: `tl-` + the id (25 characters; Printful takes 32).
 * Our ids are base64url and may start with `-` or `_`; the prefix keeps them from doing so
 * (a draft whose external id started with `-` did not show in Printful's dashboard).
 */
export const printfulExternalId = (orderId: string) => `tl-${orderId}`;

export function printfulPartner(options: PrintfulOptions): PrintPartner {
  const call = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const request = (path: string, init: { method?: string; body?: string } = {}) =>
    call(`${PRINTFUL_API}${path}`, {
      method: init.method ?? 'GET',
      ...(init.body === undefined ? {} : { body: init.body }),
      headers: { authorization: `Bearer ${options.token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });

  return {
    name: 'printful',
    async lookup(orderId) {
      const response = await request(`/orders/@${encodeURIComponent(printfulExternalId(orderId))}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(await problem(response));
      const { result } = orderStateSchema.parse(await response.json());
      const status = printfulStatus(result.status);
      if (!status) throw new Error(`Printful: unknown order status ${result.status}`);
      return { status, tracking: trackingOf(result.shipments ?? []) };
    },
    async submit(order, product, fileUrl, address, submitOptions) {
      const variant = PRINTFUL_VARIANTS[product.id];
      const body = {
        external_id: printfulExternalId(order.id),
        shipping: 'STANDARD',
        recipient: printfulRecipient(address, order.buyer?.email ?? null),
        items: [
          {
            external_id: printfulExternalId(order.id),
            variant_id: variant,
            quantity: 1,
            name: product.label,
            files: [{ type: 'default', url: fileUrl }],
          },
        ],
      };
      const confirm = submitOptions?.draft ? 'false' : 'true';
      const response = await request(`/orders?confirm=${confirm}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (response.ok) {
        return { ref: String(okSchema.parse(await response.json()).result.id) };
      }
      const why = await problem(response);
      // A retry of an order Printful already has: use the first one.
      if (/external id/iu.test(why) && /exist/iu.test(why)) {
        const existing = await request(
          `/orders/@${encodeURIComponent(printfulExternalId(order.id))}`,
        );
        if (existing.ok) return { ref: String(okSchema.parse(await existing.json()).result.id) };
      }
      throw new Error(why);
    },
  };
}

/** Cancels a draft; Printful keeps it in the list as canceled (the live test cleans up with it). */
export async function deletePrintfulDraft(options: PrintfulOptions, ref: string): Promise<void> {
  const call = options.fetch ?? fetch;
  const response = await call(`${PRINTFUL_API}/orders/${encodeURIComponent(ref)}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${options.token}` },
    signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
  });
  if (!response.ok) throw new Error(await problem(response));
}
