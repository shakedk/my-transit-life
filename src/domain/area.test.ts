import { describe, expect, it } from 'vitest';
import {
  areaBboxSchema,
  areaSystemListSchema,
  formatBbox,
  parseBboxKey,
  formatNear,
  parseNear,
  roundNear,
  MAX_AREA_SYSTEMS,
  placeListSchema,
  roundBboxOutward,
  type Bbox,
} from './area';

describe('areaBboxSchema', () => {
  it('accepts a city-sized box', () => {
    expect(areaBboxSchema.parse([13.35, 52.49, 13.45, 52.54])).toEqual([
      13.35, 52.49, 13.45, 52.54,
    ]);
    expect(areaBboxSchema.safeParse([-74.5, 40.2, -73.5, 41.2]).success).toBe(true);
  });

  it.each([
    ['west after east', [13.45, 52.49, 13.35, 52.54], 'West must be less than east'],
    ['empty width', [13.4, 52.49, 13.4, 52.54], 'West must be less than east'],
    ['south after north', [13.35, 52.54, 13.45, 52.49], 'South must be less than north'],
    ['too wide', [13, 52, 14.01, 52.5], 'too big'],
    ['too tall', [13, 52, 13.5, 53.01], 'too big'],
    ['latitude past 85', [0, 84.5, 0.5, 85.1], 'Latitude must be'],
    ['longitude past 180', [179.5, 0, 180.5, 0.5], 'Longitude must be'],
    ['not finite', [Number.NaN, 0, 1, 1], ''],
  ] as const)('refuses %s', (_, box, message) => {
    const result = areaBboxSchema.safeParse(box);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain(message);
  });
});

describe('roundBboxOutward', () => {
  it('grows the box to the 0.01° grid, never shrinks it', () => {
    expect(roundBboxOutward([13.3512, 52.4999, 13.4401, 52.5301])).toEqual([
      13.35, 52.49, 13.45, 52.54,
    ]);
    expect(roundBboxOutward([-74.0012, -33.123, -73.9, -33.1])).toEqual([
      -74.01, -33.13, -73.9, -33.1,
    ]);
  });

  it('keeps values already on the grid, despite float noise (0.29 * 100 = 28.999…)', () => {
    const box: Bbox = [0.29, 0.57, 1.15, 1.29];
    expect(roundBboxOutward(box)).toEqual(box);
    expect(formatBbox(roundBboxOutward(box))).toBe('0.29,0.57,1.15,1.29');
  });

  it('stays in range at the edges', () => {
    expect(roundBboxOutward([179.995, 84.995, 179.999, 84.999])).toEqual([179.99, 84.99, 180, 85]);
  });

  it('formats with two decimals', () => {
    expect(formatBbox([13.3, 52, 13.45, 52.5])).toBe('13.30,52.00,13.45,52.50');
  });

  it('reads its own format back', () => {
    expect(parseBboxKey(formatBbox([34.74, 32.03, 34.82, 32.12]))).toEqual([
      34.74, 32.03, 34.82, 32.12,
    ]);
  });
});

describe('roundNear', () => {
  it('rounds to the 0.5° grid, wraps longitude and caps latitude', () => {
    expect(roundNear([2.3522, 48.8566])).toEqual([2.5, 49]);
    expect(roundNear([-73.94, 40.65])).toEqual([-74, 40.5]);
    expect(roundNear([181, 89])).toEqual([-179, 85]);
    expect(roundNear([-179.9, 0])).toEqual([180, 0]);
    expect(parseNear(formatNear([2.5, 49]))).toEqual([2.5, 49]);
    expect(parseNear('1,2,3')).toBeNull();
    expect(parseNear('a,b')).toBeNull();
  });
});

describe('response contracts', () => {
  it('caps the systems and needs at least one mode each', () => {
    const system = {
      source: 'transitland',
      id: 'o-u33d-berlinerverkehrsbetriebe',
      name: 'Berliner Verkehrsbetriebe',
      shortName: 'BVG',
      modes: ['subway'],
      scope: 'local',
      place: 'Berlin, Germany',
    };
    expect(areaSystemListSchema.safeParse({ systems: [system] }).success).toBe(true);
    expect(areaSystemListSchema.safeParse({ systems: [{ ...system, modes: [] }] }).success).toBe(
      false,
    );
    const many = Array.from({ length: MAX_AREA_SYSTEMS + 1 }, () => system);
    expect(areaSystemListSchema.safeParse({ systems: many }).success).toBe(false);
  });

  it('accepts a place with or without a box, but not a reversed box', () => {
    const place = {
      name: 'Kreuzberg',
      detail: 'Neighbourhood · Berlin, Germany',
      kind: 'neighbourhood',
      center: [13.4, 52.5],
      bbox: [13.36, 52.48, 13.45, 52.51],
    };
    const attribution = 'Powered by Geoapify · © OpenStreetMap contributors';
    expect(placeListSchema.safeParse({ places: [place], attribution }).success).toBe(true);
    expect(
      placeListSchema.safeParse({ places: [{ ...place, bbox: null }], attribution }).success,
    ).toBe(true);
    expect(
      placeListSchema.safeParse({
        places: [{ ...place, bbox: [13.45, 52.48, 13.36, 52.51] }],
        attribution,
      }).success,
    ).toBe(false);
  });
});
