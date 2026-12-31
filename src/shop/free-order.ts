// The free phase's form in the browser: the invite code, the email and the shipping address, as
// typed, and the check before the order starts (the server checks again).

import { NEEDS_STATE, SHIP_COUNTRIES } from './address';
import { redeemRequestSchema, type RedeemInput } from './order';

export interface FreeForm {
  code: string;
  email: string;
  name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2, or empty before the buyer picks one. */
  country: string;
}

export const EMPTY_FREE_FORM: FreeForm = {
  code: '',
  email: '',
  name: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  postalCode: '',
  country: '',
};

/** The form's labels, also used in its error messages. */
export const FREE_FORM_LABELS: Readonly<Record<keyof FreeForm, string>> = {
  code: 'Invite code',
  email: 'Email',
  name: 'Full name',
  line1: 'Address',
  line2: 'Address line 2 (optional)',
  city: 'City',
  state: 'State or province',
  postalCode: 'Postal code',
  country: 'Country',
};

/** True when the country needs a state and a postal code (the form marks them required). */
export const needsState = (country: string): boolean => NEEDS_STATE.has(country);

export function redeemInput(form: FreeForm): RedeemInput {
  return {
    code: form.code,
    email: form.email.trim(),
    address: {
      name: form.name,
      line1: form.line1,
      line2: form.line2,
      city: form.city,
      state: form.state,
      postalCode: form.postalCode,
      country: form.country,
    },
  };
}

const isFormField = (key: unknown): key is keyof FreeForm =>
  typeof key === 'string' && Object.hasOwn(FREE_FORM_LABELS, key);

/** The first problem in the form, such as "City: Required.", or null when it is complete. */
export function freeFormProblem(form: FreeForm): string | null {
  if (!form.country) return `${FREE_FORM_LABELS.country}: Choose one.`;
  const result = redeemRequestSchema.safeParse(redeemInput(form));
  if (result.success) return null;
  const issue = result.error.issues[0];
  const field = issue?.path.at(-1);
  const label = isFormField(field) ? FREE_FORM_LABELS[field] : null;
  return label
    ? `${label}: ${issue?.message ?? 'Check it.'}`
    : (issue?.message ?? 'Check the form.');
}

/** The countries for the form's list, by name in the buyer's language. */
export function countryOptions(locale?: string): { value: string; label: string }[] {
  const names = new Intl.DisplayNames(locale ? [locale] : undefined, { type: 'region' });
  return SHIP_COUNTRIES.map((code) => ({ value: code, label: names.of(code) ?? code })).toSorted(
    (a, b) => a.label.localeCompare(b.label, locale),
  );
}

/** The country in the browser's language tag (`en-GB` → `GB`) when we ship there, else empty. */
export function guessCountry(language: string | undefined): string {
  const region = language?.split('-').find((part, i) => i > 0 && /^[A-Z]{2}$/u.test(part));
  return region && SHIP_COUNTRIES.includes(region) ? region : '';
}
