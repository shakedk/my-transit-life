import { describe, expect, it } from 'vitest';
import { assertEnv, findEnvProblems } from './env';

describe('findEnvProblems', () => {
  it('accepts an empty environment: every variable is optional', () => {
    expect(findEnvProblems({})).toEqual([]);
  });

  it('treats blank values as not set, as in a copied .env.example', () => {
    expect(
      findEnvProblems({ TRANSITLAND_API_KEY: '', NEXT_PUBLIC_MAPBOX_TOKEN: '  ', TRUST_PROXY: '' }),
    ).toEqual([]);
  });

  it('accepts valid values', () => {
    expect(
      findEnvProblems({
        TRANSITLAND_API_KEY: 'abc',
        NEXT_PUBLIC_MAPBOX_TOKEN: ' pk.eyJ1 ',
        TRANSITLAND_DAILY_BUDGET: '300',
        TRUST_PROXY: 'None',
        TRANSIT_LIFE_DEV_PAGES: '1',
        TRANSITLAND_ALLOW_BODS: '0',
      }),
    ).toEqual([]);
    for (const value of ['none', '1', '10']) {
      expect(findEnvProblems({ TRUST_PROXY: value })).toEqual([]);
    }
  });

  it('rejects a secret Mapbox token, which Next would send to every browser', () => {
    const [problem] = findEnvProblems({ NEXT_PUBLIC_MAPBOX_TOKEN: 'sk.secret' });
    expect(problem).toMatch(/^NEXT_PUBLIC_MAPBOX_TOKEN must be a public Mapbox token/u);
  });

  it('rejects a Mapbox token with a comment joined to it', () => {
    for (const value of ['pk.eyJ1abc# Firebase web app config', 'pk.eyJ1abc next']) {
      const problems = findEnvProblems({ NEXT_PUBLIC_MAPBOX_TOKEN: value });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^NEXT_PUBLIC_MAPBOX_TOKEN has characters/u);
    }
  });

  it.each([
    ['TRANSITLAND_DAILY_BUDGET', '3OO'],
    ['TRANSITLAND_DAILY_BUDGET', '-1'],
    ['TRUST_PROXY', 'yes'],
    ['TRUST_PROXY', 'vercel'],
    ['TRUST_PROXY', '0'],
    ['TRUST_PROXY', '11'],
    ['TRANSIT_LIFE_DEV_PAGES', 'true'],
    ['TRANSITLAND_ALLOW_BODS', 'yes'],
  ])('rejects %s=%s', (name, value) => {
    const problems = findEnvProblems({ [name]: value });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^${name} must be`, 'u'));
  });

  it('never puts a value in a message', () => {
    const problems = findEnvProblems({ NEXT_PUBLIC_MAPBOX_TOKEN: 'sk.TOPSECRET' });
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
