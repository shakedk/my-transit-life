import { describe, expect, it } from 'vitest';
import { assertEnv, findEnvProblems } from './env';

describe('findEnvProblems', () => {
  it('accepts an empty environment: every variable is optional', () => {
    expect(findEnvProblems({})).toEqual([]);
  });

  it('treats blank values as not set, as in a copied .env.example', () => {
    expect(
      findEnvProblems({
        TRANSITLAND_API_KEY: '',
        TRANSITLAND_DAILY_BUDGET: '  ',
        TRUST_PROXY: '',
        GEOAPIFY_API_KEY: ' ',
        GEOAPIFY_DAILY_BUDGET: '',
      }),
    ).toEqual([]);
  });

  it('accepts valid values', () => {
    expect(
      findEnvProblems({
        TRANSITLAND_API_KEY: 'abc',
        TRANSITLAND_DAILY_BUDGET: '300',
        TRUST_PROXY: 'None',
        TRANSIT_LIFE_DEV_PAGES: '1',
        TRANSITLAND_ALLOW_BODS: '0',
        GEOAPIFY_API_KEY: 'def',
        GEOAPIFY_DAILY_BUDGET: '2500',
        SHOP_ENABLED: '1',
        TURNSTILE_SECRET_KEY: 'ghi',
        SITE_URL: 'https://transitlife.co',
      }),
    ).toEqual([]);
    for (const value of ['none', '1', '10']) {
      expect(findEnvProblems({ TRUST_PROXY: value })).toEqual([]);
    }
  });

  it.each([
    ['TRANSITLAND_DAILY_BUDGET', '3OO'],
    ['TRANSITLAND_DAILY_BUDGET', '-1'],
    ['GEOAPIFY_DAILY_BUDGET', '2.5k'],
    ['GEOAPIFY_DAILY_BUDGET', '-1'],
    ['TRUST_PROXY', 'yes'],
    ['TRUST_PROXY', 'vercel'],
    ['TRUST_PROXY', '0'],
    ['TRUST_PROXY', '11'],
    ['TRANSIT_LIFE_DEV_PAGES', 'true'],
    ['TRANSITLAND_ALLOW_BODS', 'yes'],
    ['SHOP_ENABLED', 'yes'],
    ['SITE_URL', 'transitlife.co'],
    ['SITE_URL', 'ftp://transitlife.co'],
  ])('rejects %s=%s', (name, value) => {
    const problems = findEnvProblems({ [name]: value });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^${name} must be`, 'u'));
  });

  it('never puts a value in a message', () => {
    const problems = findEnvProblems({ TRANSITLAND_DAILY_BUDGET: 'TOPSECRET' });
    expect(problems.join('\n')).not.toContain('TOPSECRET');
  });
});

describe('assertEnv', () => {
  it('does nothing for a valid environment', () => {
    expect(() => assertEnv({ TRUST_PROXY: 'none' })).not.toThrow();
  });

  it('throws with every problem', () => {
    expect(() => assertEnv({ TRUST_PROXY: 'yes', TRANSIT_LIFE_DEV_PAGES: '2' })).toThrow(
      /TRUST_PROXY must be[\s\S]*TRANSIT_LIFE_DEV_PAGES must be/u,
    );
  });
});
