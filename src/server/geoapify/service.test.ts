import { describe, expect, it, vi } from 'vitest';
import { networkFailure, urlOf } from '../transitland/test-fixtures';
import { UpstreamBudget } from '../upstream-budget';
import { createGeoapifyClient } from './client';
import { createPlacesService, normalizePlaceText, PLACES_TTL_MS, UPSTREAM_LIMIT } from './service';
import { autocompleteFixture } from './test-fixtures';

function setup(answer: () => unknown = autocompleteFixture, budget?: UpstreamBudget) {
  let time = 0;
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(answer())));
  const client = createGeoapifyClient({ apiKey: 'k', fetch: fetchMock, log: () => undefined });
  const service = createPlacesService({
    client,
    now: () => time,
    ...(budget ? { budget } : {}),
  });
  const asked = () => fetchMock.mock.calls.map(([input]) => urlOf(input));
  return {
    service,
    fetchMock,
    asked,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe('normalizePlaceText', () => {
  it('trims, collapses spaces and folds case', () => {
    expect(normalizePlaceText('  New\t  York ')).toBe('new york');
  });
});

describe('searchPlaces', () => {
  it('asks Geoapify once per search (case and spaces ignored) and caches it a day', async () => {
    const { service, fetchMock, asked, advance } = setup();
    const first = await service.searchPlaces(' Kreuzberg ', null);
    expect(first.map((p) => p.kind)).toEqual(['neighbourhood', 'district', 'town', 'region']);
    expect(Object.fromEntries(asked()[0]!.searchParams)).toEqual({
      text: 'kreuzberg',
      limit: String(UPSTREAM_LIMIT),
      format: 'json',
      apiKey: 'k',
    });
    advance(PLACES_TTL_MS - 1);
    expect(await service.searchPlaces('KREUZBERG', null)).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    advance(2);
    await service.searchPlaces('kreuzberg', null);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keys the cache by language too, and sends it', async () => {
    const { service, fetchMock, asked } = setup();
    await service.searchPlaces('kreuzberg', null);
    await service.searchPlaces('kreuzberg', 'de');
    await service.searchPlaces('kreuzberg', 'de');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(asked()[1]!.searchParams.get('lang')).toBe('de');
  });

  it('ranks places near the map first: the point on a 0.5° grid, in the cache key too', async () => {
    const { service, fetchMock, asked } = setup();
    await service.searchPlaces('Le Marais', null, undefined, [2.3522, 48.8566]);
    expect(asked()[0]!.searchParams.get('bias')).toBe('proximity:2.5,49');
    // A view in the same grid cell shares the answer; another cell asks again.
    await service.searchPlaces('Le Marais', null, undefined, [2.4, 48.9]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await service.searchPlaces('Le Marais', null, undefined, [13.4, 52.5]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await service.searchPlaces('Le Marais', null);
    expect(asked()[2]!.searchParams.has('bias')).toBe(false);
  });

  it('shares one call between identical searches at the same time', async () => {
    const { service, fetchMock } = setup();
    await Promise.all([service.searchPlaces('mitte', null), service.searchPlaces('Mitte', null)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('answers "upstream" for an answer it cannot read, and asks again next time', async () => {
    let calls = 0;
    const { service, fetchMock } = setup(() =>
      ++calls === 1 ? { type: 'FeatureCollection' } : autocompleteFixture(),
    );
    expect((await networkFailure(service.searchPlaces('mitte', null))).code).toBe('upstream');
    expect(await service.searchPlaces('mitte', null)).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('charges the budget before calling out', async () => {
    const budget = new UpstreamBudget({
      client: { capacity: 1, refillPerSecond: 0.001 },
      global: { capacity: 10, refillPerSecond: 1 },
      daily: 10,
      clientDaily: 10,
    });
    const { service, fetchMock } = setup(autocompleteFixture, budget);
    await service.searchPlaces('mitte', null, { client: 'a' });
    expect(
      (await networkFailure(service.searchPlaces('wedding', null, { client: 'a' }))).code,
    ).toBe('rate-limited');
    // A cached search costs nothing.
    expect(await service.searchPlaces('mitte', null, { client: 'a' })).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
