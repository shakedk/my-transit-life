import { describe, expect, it } from 'vitest';
import type { Bbox } from '@/domain/area';
import { coverage, serviceArea, spanKm, systemModes, systemScope, toAreaSystems } from './area';
import { operatorsEnvelope, parseEach, rawOperatorSchema, type RawOperator } from './schemas';
import { fixture } from './test-fixtures';

const MITTE: Bbox = [13.35, 52.49, 13.45, 52.54];

const berlin = () =>
  parseEach(operatorsEnvelope.parse(fixture('operatorsBerlinArea')).operators, rawOperatorSchema);

/** A box-shaped service area. */
const box = ([w, s, e, n]: Bbox) => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});

function operator(
  id: string,
  area: Bbox | null,
  routeTypes: number[] | null,
  basic: number[] | null = null,
): RawOperator {
  return rawOperatorSchema.parse({
    onestop_id: id,
    name: id.slice(2),
    agencies: [
      {
        route_types: routeTypes,
        route_types_basic: basic,
        ...(area ? { geometry: box(area) } : {}),
      },
    ],
  });
}

describe('serviceArea and spanKm', () => {
  it('measure the box around every agency, at its middle latitude', () => {
    const op = rawOperatorSchema.parse({
      onestop_id: 'o-u33d-two',
      agencies: [
        { geometry: box([13, 52, 13.5, 52.5]) },
        {
          geometry: { type: 'MultiPolygon', coordinates: [box([14, 53, 14.2, 53.2]).coordinates] },
        },
      ],
    });
    expect(serviceArea(op)).toEqual([13, 52, 14.2, 53.2]);
    // 1° of latitude is about 110.6 km.
    expect(spanKm([0, 0, 0.5, 1])).toBeCloseTo(110.57, 1);
    // 1° of longitude at 60° N is about half of 111.3 km.
    expect(spanKm([0, 59.9, 1, 60.1])).toBeCloseTo(55.66, 0);
  });

  it('skip malformed geometry and answer null when nothing is usable', () => {
    const op = rawOperatorSchema.parse({
      onestop_id: 'o-u33d-bad',
      agencies: [
        { geometry: { type: 'Point', coordinates: [13, 52] } },
        { geometry: { type: 'Polygon', coordinates: [[['x', 1], [200, 10], null]] } },
        { geometry: 'junk' },
        {},
      ],
    });
    expect(serviceArea(op)).toBeNull();
  });
});

describe('systemModes', () => {
  it('maps extended route types, each mode once, in display order', () => {
    expect(systemModes(operator('o-u33d-bvg', null, [1000, 900, 700, 400]))).toEqual([
      'subway',
      'tram',
      'bus',
      'ferry',
    ]);
    expect(systemModes(operator('o-u33d-sbahn', null, [109, 700]))).toEqual(['rail', 'bus']);
    expect(systemModes(operator('o-u33d-coach', null, [201]))).toEqual(['coach']);
  });

  it('falls back to the basic types, and keeps "other" only when it is all there is', () => {
    expect(systemModes(operator('o-u33d-a', null, [], [0, 3]))).toEqual(['tram', 'bus']);
    expect(systemModes(operator('o-u33d-b', null, [1700, 3]))).toEqual(['bus']);
    expect(systemModes(operator('o-u33d-c', null, [1700]))).toEqual(['other']);
    expect(systemModes(operator('o-u33d-d', null, null))).toEqual([]);
  });
});

describe('systemScope', () => {
  it('is local up to 100 km, regional up to 500 km, long-distance beyond', () => {
    expect(systemScope(operator('o-u33d-city', [13, 52.3, 13.7, 52.7], [700]))).toBe('local');
    expect(systemScope(operator('o-u33d-region', [12, 52, 15, 54], [106]))).toBe('regional');
    expect(systemScope(operator('o-u33d-country', [6, 47, 15, 55], [106]))).toBe('long-distance');
  });

  it('makes long-distance rail and coaches long-distance beyond the local span', () => {
    for (const type of [101, 102, 105, 200, 201, 202]) {
      expect(systemScope(operator('o-u33d-ld', [12, 52, 15, 54], [3, type]))).toBe('long-distance');
      // A small operator stays local, whatever its route types say.
      expect(systemScope(operator('o-u33d-small', [13, 52.3, 13.7, 52.7], [type]))).toBe('local');
    }
    // Regional rail (106) and commuter coaches (208) are not long-distance types.
    expect(systemScope(operator('o-u33d-r', [12, 52, 15, 54], [106, 208]))).toBe('regional');
  });

  it('is regional when the service area is unknown', () => {
    expect(systemScope(operator('o-u33d-none', null, [700]))).toBe('regional');
  });
});

describe('coverage', () => {
  it('is the share of the view inside the service area', () => {
    expect(coverage(MITTE, [13, 52, 14, 53])).toBe(1);
    expect(coverage(MITTE, [13.4, 52, 14, 53])).toBeCloseTo(0.5, 5);
    expect(coverage(MITTE, [14, 52, 15, 53])).toBe(0);
    expect(coverage(MITTE, null)).toBe(0);
  });
});

describe('toAreaSystems', () => {
  it('lists central Berlin local first, then regional, then long-distance', () => {
    const systems = toAreaSystems(berlin(), MITTE);
    expect(systems.map((s) => [s.shortName ?? s.name, s.scope])).toEqual([
      ['BVG', 'local'],
      ['S-Bahn Berlin', 'local'],
      ['DB Regio Bus Ost GmbH1', 'local'],
      // Both cover the whole view, so by name.
      ['DB Regio Nordost', 'regional'],
      ['NEB Niederbarnimer Eisenbahn', 'regional'],
      ['DB', 'long-distance'],
      ['Flixbus', 'long-distance'],
      ['FlixBus-de', 'long-distance'],
      ['FlixTrain-de', 'long-distance'],
      ['ÖBB', 'long-distance'],
    ]);
    const bvg = systems[0]!;
    expect(bvg).toEqual({
      source: 'transitland',
      id: 'o-u33d-berlinerverkehrsbetriebe',
      name: 'Berliner Verkehrsbetriebe',
      shortName: 'BVG',
      modes: ['subway', 'tram', 'bus', 'ferry'],
      scope: 'local',
      place: 'Berlin, Germany',
    });
    expect(systems[1]!.modes).toEqual(['rail', 'bus']);
  });

  it('puts the system that covers more of the view first, then sorts by name', () => {
    const systems = toAreaSystems(
      [
        operator('o-u33d-zeta', [13.4, 52.3, 13.7, 52.7], [700]),
        operator('o-u33d-beta', [13, 52.3, 13.7, 52.7], [700]),
        operator('o-u33d-alpha', [13, 52.3, 13.7, 52.7], [700]),
      ],
      MITTE,
    );
    expect(systems.map((s) => s.id)).toEqual(['o-u33d-alpha', 'o-u33d-beta', 'o-u33d-zeta']);
  });

  it('drops invalid ids, repeats (the first record wins) and systems with no mode', () => {
    const systems = toAreaSystems(
      [
        operator('bad id', null, [700]),
        operator('o-u33d-dup', [13, 52.3, 13.7, 52.7], [700]),
        operator('o-u33d-dup', null, [2]),
        operator('o-u33d-nomodes', [13, 52.3, 13.7, 52.7], null),
      ],
      MITTE,
    );
    expect(systems.map((s) => [s.id, s.scope, s.modes])).toEqual([
      ['o-u33d-dup', 'local', ['bus']],
    ]);
  });

  it('keeps at most 40, local ones first', () => {
    const many = Array.from({ length: 50 }, (_, i) =>
      operator(`o-u33d-op${i}`, i < 10 ? null : [13, 52.3, 13.7, 52.7], [700]),
    );
    const systems = toAreaSystems(many, MITTE);
    expect(systems).toHaveLength(40);
    expect(systems.every((s) => s.scope === 'local')).toBe(true);
  });
});
