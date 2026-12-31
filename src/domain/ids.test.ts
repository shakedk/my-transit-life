import { describe, expect, it } from 'vitest';
import {
  localIdSchema,
  MAX_ID_LENGTH,
  networkIdSchema,
  newLocalId,
  routeIdSchema,
  routeOnestopIdSchema,
  stopIdSchema,
  stopOnestopIdSchema,
} from './ids';

/** For each value, whether `schema` accepts it. */
function accepts(schema: { safeParse(v: unknown): { success: boolean } }, values: unknown[]) {
  return values.map((value) => [value, schema.safeParse(value).success]);
}

describe('network ids (operator Onestop ids)', () => {
  it('reject null, empty, the wrong kind, bad geohashes and unsafe characters', () => {
    const bad = [
      null,
      undefined,
      42,
      '',
      'o-',
      'o-u33d-',
      '-u33d-x',
      'x-u33d-x',
      'o-U33D-x', // geohashes are lowercase
      'o-u33a-x', // no 'a' in the geohash alphabet
      'r-u33dc1-m2', // a route, not a network
      'o-u33d-a b',
      'o-u33d-a/b',
      'o-u33d-a?b=c',
      'o-u33d-a&b',
      'o-u33d-a"b',
      'o-u33d-a\nb',
      `o-u33d-${'a'.repeat(MAX_ID_LENGTH)}`,
      'o-~~~', // a name needs a letter or a digit
      'o-db~regio/x',
      `o-${'a'.repeat(MAX_ID_LENGTH)}`,
    ];
    expect(accepts(networkIdSchema, bad)).toEqual(bad.map((v) => [v, false]));
  });

  it('accept real ids from Transitland', () => {
    const good = [
      'o-u33d-berlinerverkehrsbetriebe',
      'o-gcpv-londonundergroundtfl',
      // Hand-picked ids with no geohash.
      'o-db~regio~nordost',
      'o-db~fernverkehr',
      'o-pol~regio',
    ];
    expect(accepts(networkIdSchema, good)).toEqual(good.map((v) => [v, true]));
  });
});

describe('route and stop Onestop ids', () => {
  it('accept real ids, including letters outside ASCII', () => {
    expect(routeOnestopIdSchema.safeParse('r-u33dc1-m2').success).toBe(true);
    expect(stopOnestopIdSchema.safeParse('s-u33db1f2m3-lesser~ury~wegberlin').success).toBe(true);
    expect(stopOnestopIdSchema.safeParse('s-u33dcnrer1-suschönhauseralleeberlin').success).toBe(
      true,
    );
    expect(stopOnestopIdSchema.safeParse('r-u33dc1-m2').success).toBe(false);
  });
});

describe('route and stop keys', () => {
  it('reject null, empty, dot-only, path and query characters, and over-long keys', () => {
    const bad = [
      null,
      '',
      '.',
      '..',
      '...',
      'a/b',
      '../x',
      'a\\b',
      'a b',
      'a?b',
      'a#b',
      'a%2F',
      'x'.repeat(201),
    ];
    expect(accepts(routeIdSchema, bad)).toEqual(bad.map((v) => [v, false]));
    expect(accepts(stopIdSchema, bad)).toEqual(bad.map((v) => [v, false]));
  });

  it('accept numeric Transitland ids and Onestop ids', () => {
    const good = ['174089288', 'r-u33d-m8', 's-u33dcnrer1-suschönhauseralleeberlin', 'tl:42'];
    expect(accepts(routeIdSchema, good)).toEqual(good.map((v) => [v, true]));
  });
});

describe('local ids', () => {
  it('accept new ids and reject unsafe ones', () => {
    expect(localIdSchema.safeParse(newLocalId()).success).toBe(true);
    const bad = ['', 'a b', '../x', 'x'.repeat(65), '<id>'];
    expect(accepts(localIdSchema, bad)).toEqual(bad.map((v) => [v, false]));
  });
});
