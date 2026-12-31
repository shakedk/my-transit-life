import { describe, expect, it } from 'vitest';
import { addressSchema, SHIP_COUNTRIES } from './address';

const IL = {
  name: '  Free Buyer ',
  line1: '1 Example Street',
  line2: '',
  city: 'Tel Aviv',
  state: '',
  postalCode: '6100000',
  country: 'il',
};

describe('the shipping address', () => {
  it('trims the lines, reads empty lines as none, and capitalizes the country', () => {
    expect(addressSchema.parse(IL)).toEqual({
      name: 'Free Buyer',
      line1: '1 Example Street',
      line2: null,
      city: 'Tel Aviv',
      state: null,
      postalCode: '6100000',
      country: 'IL',
    });
    expect(addressSchema.parse({ ...IL, line2: null, postalCode: null }).postalCode).toBeNull();
  });

  it('needs a name, a street and a city', () => {
    expect(addressSchema.safeParse({ ...IL, name: ' ' }).success).toBe(false);
    expect(addressSchema.safeParse({ ...IL, line1: '' }).success).toBe(false);
    expect(addressSchema.safeParse({ ...IL, city: '' }).success).toBe(false);
    expect(addressSchema.safeParse({ ...IL, city: 'x'.repeat(101) }).success).toBe(false);
  });

  it('needs a state and a postal code in the US, Canada and Australia', () => {
    const us = { ...IL, country: 'US', postalCode: '' };
    const issues = addressSchema.safeParse(us).error?.issues.map((i) => i.path.join('.'));
    expect(issues).toEqual(['state', 'postalCode']);
    expect(addressSchema.safeParse({ ...us, state: 'NY', postalCode: '10001' }).success).toBe(true);
  });

  it('takes only countries we ship to', () => {
    expect(SHIP_COUNTRIES).toContain('IL');
    expect(SHIP_COUNTRIES.every((code) => /^[A-Z]{2}$/u.test(code))).toBe(true);
    expect(new Set(SHIP_COUNTRIES).size).toBe(SHIP_COUNTRIES.length);
    for (const country of ['RU', 'IR', 'KP', 'XX', 'ISR', '']) {
      expect(addressSchema.safeParse({ ...IL, country }).success).toBe(false);
    }
  });

  it('refuses extra fields', () => {
    expect(addressSchema.safeParse({ ...IL, phone: '1' }).success).toBe(false);
  });
});
