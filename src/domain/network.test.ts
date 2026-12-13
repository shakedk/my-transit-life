import { describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  NetworkError,
  networkListSchema,
  routeListSchema,
  routeModeFromGtfs,
  stopListSchema,
} from './network';

describe('routeModeFromGtfs', () => {
  it.each([
    [Number.NaN, 'other'],
    [-1, 'other'],
    [3.5, 'other'],
    [99, 'other'],
    [1700, 'other'],
  ])('maps the odd code %s to %s', (code, mode) => {
    expect(routeModeFromGtfs(code)).toBe(mode);
  });

  it.each([
    [0, 'tram'],
    [1, 'subway'],
    [2, 'rail'],
    [3, 'bus'],
    [4, 'ferry'],
    [5, 'cable-tram'],
    [6, 'aerial-lift'],
    [7, 'funicular'],
    [11, 'trolleybus'],
    [12, 'monorail'],
  ])('maps the basic code %i to %s', (code, mode) => {
    expect(routeModeFromGtfs(code)).toBe(mode);
  });

  it.each([
    [100, 'rail'],
    [109, 'rail'],
    [200, 'coach'],
    [400, 'subway'],
    [401, 'subway'],
    [405, 'monorail'],
    [700, 'bus'], // BVG buses (checked against Transitland, 2026-12-08)
    [800, 'trolleybus'],
    [900, 'tram'], // BVG trams
    [1000, 'ferry'], // BVG ferries
    [1200, 'ferry'],
    [1300, 'aerial-lift'],
    [1400, 'funicular'],
  ])('maps the extended code %i to %s', (code, mode) => {
    expect(routeModeFromGtfs(code)).toBe(mode);
  });
});

describe('API response schemas', () => {
  it('reject null, empty and malformed bodies', () => {
    for (const body of [null, undefined, {}, { networks: null }, { networks: [{}] }, 'x']) {
      expect(networkListSchema.safeParse(body).success).toBe(false);
    }
    expect(routeListSchema.safeParse({ routes: [{ id: 'r-u33d-1' }] }).success).toBe(false);
    expect(stopListSchema.safeParse({ stops: [{ id: 's-u33d-1', name: 'A' }] }).success).toBe(
      false,
    );
  });

  it('accept well-formed bodies', () => {
    expect(
      networkListSchema.safeParse({
        networks: [
          {
            id: 'o-u33d-berlinerverkehrsbetriebe',
            name: 'Berliner Verkehrsbetriebe',
            shortName: 'BVG',
            place: 'Berlin, Germany',
            source: 'transitland',
            attribution: null,
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      routeListSchema.safeParse({
        routes: [
          {
            id: '174089288',
            onestopId: 'r-u33dq-61',
            networkId: 'o-u33d-berlinerverkehrsbetriebe',
            shortName: '61',
            longName: '',
            mode: 'bus',
            color: null,
            textColor: null,
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      stopListSchema.safeParse({
        stops: [
          {
            id: '5004',
            onestopId: 's-u33db6s9s7-berlininvalidenpark',
            name: 'Berlin, Invalidenpark',
            station: 'Invalidenpark',
            position: [13.38, 52.53],
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('checks the error body, so the UI shows only known codes', () => {
    expect(apiErrorSchema.safeParse({ error: { code: 'teapot', message: 'x' } }).success).toBe(
      false,
    );
    expect(
      apiErrorSchema.safeParse({ error: { code: 'timeout', message: 'Try again.' } }).success,
    ).toBe(true);
  });
});

describe('NetworkError', () => {
  it('carries a code and a safe message', () => {
    const error = new NetworkError('unavailable', 'Live data is off.');
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('unavailable');
    expect(error.name).toBe('NetworkError');
  });
});
