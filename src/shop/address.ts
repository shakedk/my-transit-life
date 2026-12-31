// The shipping address (browser form and server check). In the free phase (docs/v2/SHOP.md) the
// buyer types it into our own form, so the server checks it here before an order goes to the
// print partner. A paid order gets it from the payment provider instead.

import { z } from 'zod';

/**
 * The countries we ship to (ISO 3166-1 alpha-2). Not in the list: countries under sanctions the
 * print partners follow (CU, IR, KP, SY, RU, BY), and places with no postal service.
 */
export const SHIP_COUNTRIES: readonly string[] = [
  'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR',
  'BS BT BW BZ CA CD CF CG CH CI CK CL CM CN CO CR CV CW CY CZ DE DJ DK DM DO DZ EC EE EG',
  'ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN',
  'HR HT HU ID IE IL IM IN IQ IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI',
  'LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY',
  'MZ NA NC NE NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO',
  'RS RW SA SB SC SE SG SH SI SK SL SM SN SO SR SS ST SV SX SZ TC TD TG TH TJ TL TM TN TO',
  'TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW',
]
  .join(' ')
  .split(' ');

const SHIP_SET: ReadonlySet<string> = new Set(SHIP_COUNTRIES);

/** Countries where the print partners need a state or province, and a postal code. */
export const NEEDS_STATE: ReadonlySet<string> = new Set(['US', 'CA', 'AU']);

const text = (max: number) => z.string().trim().min(1, 'Required.').max(max, 'Too long.');
/** An optional line: empty counts as none. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'Too long.')
    .nullable()
    .transform((value) => (value ? value : null));

export const addressSchema = z
  .strictObject({
    name: text(100),
    line1: text(200),
    line2: optionalText(200),
    city: text(100),
    state: optionalText(100),
    postalCode: optionalText(20),
    /** ISO 3166-1 alpha-2. */
    country: z
      .string()
      .trim()
      .toUpperCase()
      .refine((code) => SHIP_SET.has(code), 'We do not ship to this country.'),
  })
  .superRefine((address, context) => {
    if (!NEEDS_STATE.has(address.country)) return;
    if (!address.state) {
      context.addIssue({ code: 'custom', path: ['state'], message: 'Required in this country.' });
    }
    if (!address.postalCode) {
      context.addIssue({
        code: 'custom',
        path: ['postalCode'],
        message: 'Required in this country.',
      });
    }
  });

/** A checked address. Never in a public answer. */
export type Address = z.output<typeof addressSchema>;
/** What the form sends. */
export type AddressInput = z.input<typeof addressSchema>;
