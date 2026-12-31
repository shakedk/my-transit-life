import { describe, expect, it } from 'vitest';
import {
  countryOptions,
  EMPTY_FREE_FORM,
  freeFormProblem,
  guessCountry,
  redeemInput,
  type FreeForm,
} from './free-order';
import { redeemRequestSchema } from './order';

const FILLED: FreeForm = {
  code: '7KQ2-M9XD-4TRB',
  email: ' buyer@example.com ',
  name: 'Free Buyer',
  line1: '1 Example Street',
  line2: '',
  city: 'Tel Aviv',
  state: '',
  postalCode: '6100000',
  country: 'IL',
};

describe('the free order form', () => {
  it('turns a complete form into a request the server takes', () => {
    expect(freeFormProblem(FILLED)).toBeNull();
    const request = redeemRequestSchema.parse(redeemInput(FILLED));
    expect(request.email).toBe('buyer@example.com');
    expect(request.address.line2).toBeNull();
  });

  it('names the first field to fix', () => {
    expect(freeFormProblem(EMPTY_FREE_FORM)).toBe('Country: Choose one.');
    expect(freeFormProblem({ ...FILLED, code: '' })).toBe('Invite code: Type your invite code.');
    expect(freeFormProblem({ ...FILLED, email: 'nope' })).toBe(
      'Email: Type a valid email address.',
    );
    expect(freeFormProblem({ ...FILLED, city: ' ' })).toBe('City: Required.');
    expect(freeFormProblem({ ...FILLED, country: 'US', state: '' })).toBe(
      'State or province: Required in this country.',
    );
  });

  it('guesses the country from the browser language, if we ship there', () => {
    expect(guessCountry('en-GB')).toBe('GB');
    expect(guessCountry('he-IL')).toBe('IL');
    expect(guessCountry('zh-Hant-TW')).toBe('TW');
    expect(guessCountry('en')).toBe('');
    expect(guessCountry('ru-RU')).toBe('');
    expect(guessCountry(undefined)).toBe('');
  });

  it('lists the countries by name', () => {
    const options = countryOptions('en');
    expect(options.find((o) => o.value === 'IL')?.label).toBe('Israel');
    const labels = options.map((o) => o.label);
    expect(labels).toEqual(labels.toSorted((a, b) => a.localeCompare(b, 'en')));
  });
});
