import { describe, expect, it } from 'vitest';
import { placeListSchema, PLACES_ATTRIBUTION } from '@/domain/area';
import { parseEach } from '../transitland/schemas';
import {
  autocompleteEnvelope,
  placeBbox,
  placeKind,
  rawPlaceResultSchema,
  toPlace,
  toPlaces,
  type RawPlaceResult,
} from './places';
import { autocompleteFixture } from './test-fixtures';

const results = () =>
  parseEach(autocompleteEnvelope.parse(autocompleteFixture()).results, rawPlaceResultSchema);

const result = (fields: Partial<RawPlaceResult>): RawPlaceResult =>
  rawPlaceResultSchema.parse({ result_type: 'city', name: 'X', lon: 13.4, lat: 52.5, ...fields });

describe('toPlaces', () => {
  it('keeps cities, districts, suburbs and counties; drops streets, amenities, postcodes, states', () => {
    const places = toPlaces(results());
    expect(places).toEqual([
      {
        name: 'Kreuzberg',
        detail: 'Neighbourhood · Berlin, Germany',
        kind: 'neighbourhood',
        center: [13.4033208, 52.4973515],
        bbox: [13.3682291, 52.4826401, 13.4532574, 52.5100544],
      },
      {
        name: 'Friedrichshain-Kreuzberg',
        detail: 'District · Berlin, Germany',
        kind: 'district',
        center: [13.4235, 52.5034],
        bbox: [13.368, 52.482, 13.491, 52.531],
      },
      {
        name: 'Kreuzberg',
        detail: 'Town · Altenahr, Rhineland-Palatinate, Germany',
        kind: 'town',
        center: [6.9733, 50.5056],
        bbox: [6.955, 50.495, 6.99, 50.515],
      },
      {
        name: 'Kings County',
        detail: 'Region · NY, United States of America',
        kind: 'region',
        center: [-73.9496, 40.6501],
        bbox: [-74.0421, 40.5705, -73.8334, 40.7395],
      },
    ]);
    expect(placeListSchema.safeParse({ places, attribution: PLACES_ATTRIBUTION }).success).toBe(
      true,
    );
  });

  it('keeps at most 6', () => {
    const many = Array.from({ length: 10 }, (_, i) => result({ name: `Town ${i}` }));
    expect(toPlaces(many)).toHaveLength(6);
  });
});

describe('placeKind', () => {
  it.each([
    ['city', null, 'city'],
    ['city', 'populated_place.town', 'town'],
    ['city', 'populated_place.village', 'town'],
    ['district', null, 'district'],
    ['suburb', null, 'neighbourhood'],
    ['county', null, 'region'],
    ['street', null, null],
    ['amenity', null, null],
    ['building', null, null],
    ['postcode', null, null],
    ['state', null, null],
    ['country', null, null],
    ['unknown', null, null],
  ] as const)('%s (category %s) → %s', (type, category, kind) => {
    expect(placeKind(result({ result_type: type, category }))).toBe(kind);
  });
});

describe('toPlace', () => {
  it('names a place from name, else address_line1, else the first part of formatted', () => {
    expect(toPlace(result({ name: null, address_line1: 'Mitte' }))?.name).toBe('Mitte');
    expect(toPlace(result({ name: null, formatted: 'Mitte, Berlin, Germany' }))?.name).toBe(
      'Mitte',
    );
    expect(toPlace(result({ name: '  ' }))).toBeNull();
  });

  it('builds the detail from address_line2, else from city, state and country', () => {
    expect(toPlace(result({ address_line2: 'Bavaria, Germany' }))?.detail).toBe(
      'City · Bavaria, Germany',
    );
    expect(
      toPlace(result({ name: 'Berlin', city: 'Berlin', state: 'Berlin', country: 'Germany' }))
        ?.detail,
    ).toBe('City · Germany');
    expect(toPlace(result({}))?.detail).toBe('City');
  });

  it('drops a place with a position out of range', () => {
    expect(toPlace(result({ lon: 200 }))).toBeNull();
    expect(rawPlaceResultSchema.safeParse({ result_type: 'city', lon: 'x', lat: 1 }).success).toBe(
      false,
    );
  });
});

describe('placeBbox', () => {
  it('orders the corners, and drops boxes that are malformed or cross the antimeridian', () => {
    expect(placeBbox(result({ bbox: { lon1: 2, lat1: 3, lon2: 1, lat2: 2 } }))).toEqual([
      1, 2, 2, 3,
    ]);
    expect(placeBbox(result({ bbox: { lon1: -179, lat1: 0, lon2: 179, lat2: 1 } }))).toBeNull();
    expect(placeBbox(result({ bbox: { lon1: 0, lat1: 0, lon2: 1, lat2: 95 } }))).toBeNull();
    expect(placeBbox(result({ bbox: null }))).toBeNull();
    // A malformed bbox is dropped, not the place.
    const odd = rawPlaceResultSchema.parse({ result_type: 'city', lon: 1, lat: 1, bbox: 'x' });
    expect(odd.bbox).toBeNull();
  });
});

describe('the live answers we saw (2026-12-31)', () => {
  const base = { lon: 0, lat: 0, bbox: null, category: 'populated_place' } as const;

  it('names a borough by its own field when Geoapify names it by its city', () => {
    const brooklyn = toPlace(
      result({
        ...base,
        result_type: 'suburb',
        name: 'New York',
        city: 'New York',
        suburb: 'Brooklyn',
        category: 'administrative',
      }),
    );
    expect(brooklyn?.name).toBe('Brooklyn');
    const marais = toPlace(
      result({ ...base, result_type: 'suburb', name: 'Paris', city: 'Paris', suburb: 'Le Marais' }),
    );
    expect(marais?.name).toBe('Le Marais');
    // A right name stays, even when `suburb` holds the parent area.
    const meudon = toPlace(
      result({
        ...base,
        result_type: 'suburb',
        name: 'Le Marais',
        city: 'Meudon',
        suburb: 'Le Val',
      }),
    );
    expect(meudon?.name).toBe('Le Marais');
  });

  it('calls an OSM place point a town, not a city', () => {
    expect(placeKind(result({ ...base, result_type: 'city' }))).toBe('town');
    expect(placeKind(result({ ...base, result_type: 'city', category: 'administrative' }))).toBe(
      'city',
    );
  });

  it('drops a point inside an area of the same name', () => {
    const places = toPlaces([
      result({
        ...base,
        result_type: 'city',
        name: 'Tel-Aviv',
        category: 'administrative',
        lon: 34.78,
        lat: 32.08,
        bbox: { lon1: 34.74, lat1: 32.02, lon2: 34.85, lat2: 32.15 },
      }),
      result({ ...base, result_type: 'city', name: 'Tel Aviv', lon: 34.78, lat: 32.09 }),
      // Same name far away: a different place, kept.
      result({ ...base, result_type: 'city', name: 'Tel Aviv', lon: -80, lat: 40 }),
    ]);
    expect(places.map((p) => [p.name, p.center[0]])).toEqual([
      ['Tel-Aviv', 34.78],
      ['Tel Aviv', -80],
    ]);
  });
});
