// GET /api/places: the Geoapify proxy. handlers.test.ts covers the shared plumbing (rate limits,
// cross-site refusal, the Transitland routes); this file covers what is special to place search.
import { describe, expect, it, vi } from 'vitest';
import { placeListSchema, PLACES_ATTRIBUTION } from '@/domain/area';
import { apiErrorSchema } from '@/domain/network';
import { NO_PLACES_KEY_MESSAGE } from './api';
import { CLIENT_DAILY_SHARE, createApiContext, PLACES_BUDGET_MESSAGES } from './context';
import { autocompleteFixture } from './geoapify/test-fixtures';
import { handleNetworks, handlePlaces } from './handlers';
import { fixture, urlOf } from './transitland/test-fixtures';

vi.mock('server-only', () => ({}));

const GEO_KEY = 'geoapify-handler-key-0000';
const TL_KEY = 'transitland-handler-key-0000';
const ONE_PROXY = { kind: 'hops', hops: 1 } as const;

/** A fake upstream: Geoapify by its host, Transitland for anything else. */
function upstream(url: URL): Response {
  if (url.hostname === 'api.geoapify.com') {
    if (url.searchParams.get('text') === 'echo') {
      return new Response(`{"message":"bad apiKey ${GEO_KEY}"}`, { status: 401 });
    }
    return Response.json(autocompleteFixture());
  }
  return Response.json(fixture('operatorsBvg'));
}

function setup(
  options: { geoapifyKey?: string | null; apiKey?: string | null; daily?: number } = {},
) {
  const logs: string[] = [];
  const asked: URL[] = [];
  let time = Date.UTC(2026, 11, 29, 12); // noon UTC: no day ends during a test
  const fetchMock = vi.fn<typeof fetch>((input) => {
    const url = urlOf(input);
    asked.push(url);
    return Promise.resolve(upstream(url));
  });
  const context = createApiContext({
    apiKey: options.apiKey === undefined ? TL_KEY : options.apiKey,
    geoapifyKey: options.geoapifyKey === undefined ? GEO_KEY : options.geoapifyKey,
    fetch: fetchMock,
    log: (m) => logs.push(m),
    trustProxy: ONE_PROXY,
    now: () => time,
    ...(options.daily === undefined ? {} : { placesDailyBudget: options.daily }),
  });
  const advance = (ms: number) => {
    time += ms;
  };
  return { context, logs, asked, advance };
}

const get = (path: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { headers });
const from = (ip: string, path: string) => get(path, { 'x-forwarded-for': ip });

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const body = apiErrorSchema.parse(await response.json());
  expect(body.error.code).toBe(code);
  return body.error.message;
}

describe('input checks (the same with or without a key)', () => {
  it.each([
    '/api/places',
    '/api/places?text=',
    '/api/places?text=a',
    '/api/places?text=%20%20a%20%20',
    `/api/places?text=${'x'.repeat(81)}`,
    `/api/places?text=${'x'.repeat(401)}`,
    '/api/places?text=be%00rlin',
    '/api/places?text=berlin&text=paris',
    '/api/places?text=berlin&lang=EN',
    '/api/places?text=berlin&lang=eng',
    '/api/places?text=berlin&lang=',
    '/api/places?text=berlin&apiKey=x',
    '/api/places?text=berlin&type=street',
  ])('refuses %s with 400', async (path) => {
    const responses = await Promise.all(
      [setup(), setup({ geoapifyKey: null })].map(({ context }) =>
        handlePlaces(get(path), context),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([400, 400]);
    const bodies = await Promise.all(
      responses.map(async (r) => apiErrorSchema.parse(await r.json())),
    );
    expect(bodies.map((b) => b.error.code)).toEqual(['invalid-input', 'invalid-input']);
  });

  it('accepts 2 to 80 characters once spaces are collapsed, and a language', async () => {
    const { context } = setup();
    for (const text of [
      'ab',
      `  ${'x'.repeat(40)}   ${'y'.repeat(39)}  `,
      'Tel Aviv-Yafo',
      'תל אביב',
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      const response = await handlePlaces(
        get(`/api/places?text=${encodeURIComponent(text)}`),
        context,
      );
      expect(response.status).toBe(200);
    }
    expect((await handlePlaces(get('/api/places?text=berlin&lang=de'), context)).status).toBe(200);
  });

  it('takes a near point as lon,lat, and refuses anything else', async () => {
    const { context } = setup();
    const status = async (near: string) =>
      (await handlePlaces(get(`/api/places?text=marais&near=${encodeURIComponent(near)}`), context))
        .status;
    expect(await status('2.5,49')).toBe(200);
    expect(await status('-180,-90')).toBe(200);
    const bad = ['2.5', '2.5,49,1', 'x,49', '181,0', '0,91', ''];
    expect(await Promise.all(bad.map(status))).toEqual(bad.map(() => 400));
  });
});

describe('without a Geoapify key', () => {
  it('answers 503 "unavailable" with its own message, Transitland key or not', async () => {
    for (const apiKey of [TL_KEY, null]) {
      const { context } = setup({ geoapifyKey: null, apiKey });
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      const response = await handlePlaces(get('/api/places?text=berlin'), context);
      // oxlint-disable-next-line no-await-in-loop -- part of the same step
      expect(await expectError(response, 503, 'unavailable')).toBe(NO_PLACES_KEY_MESSAGE);
    }
  });

  it('works without a Transitland key', async () => {
    const { context } = setup({ apiKey: null });
    expect((await handlePlaces(get('/api/places?text=berlin'), context)).status).toBe(200);
    expect((await handleNetworks(get('/api/networks?search=bvg'), context)).status).toBe(503);
  });
});

describe('with a key (fake Geoapify)', () => {
  it('answers places with the credit, cached a day', async () => {
    const { context, asked } = setup();
    const response = await handlePlaces(get('/api/places?text=Kreuzberg&lang=de'), context);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/^public, max-age=3600, s-maxage=86400/u);
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    const body = placeListSchema.parse(await response.json());
    expect(body.attribution).toBe(PLACES_ATTRIBUTION);
    expect(body.places.map((p) => `${p.name} (${p.kind})`)).toEqual([
      'Kreuzberg (neighbourhood)',
      'Friedrichshain-Kreuzberg (district)',
      'Kreuzberg (town)',
      'Kings County (region)',
    ]);
    expect(asked[0]?.searchParams.get('text')).toBe('kreuzberg');
    expect(asked[0]?.searchParams.get('lang')).toBe('de');
    // The same search in other case and spacing costs nothing.
    const again = await handlePlaces(get('/api/places?text=%20kreuzBERG%20&lang=de'), context);
    expect(placeListSchema.parse(await again.json())).toEqual(body);
    expect(asked).toHaveLength(1);
  });

  it('never puts the key in a response or a log line', async () => {
    const { context, logs } = setup();
    const responses = [
      await handlePlaces(get('/api/places?text=berlin'), context),
      await handlePlaces(get('/api/places?text=echo'), context),
    ];
    expect(responses.map((r) => r.status)).toEqual([200, 503]);
    const texts = await Promise.all(responses.map((r) => r.text()));
    const headers = responses.flatMap((r) => Array.from(r.headers.values()));
    expect([...texts, ...headers, ...logs].join('\n')).not.toContain(GEO_KEY);
    expect(logs).toEqual(['autocomplete: HTTP 401 (check GEOAPIFY_API_KEY)']);
  });

  it('refuses cross-site requests before calling Geoapify', async () => {
    const { context, asked } = setup();
    const response = await handlePlaces(
      get('/api/places?text=berlin', { 'sec-fetch-site': 'cross-site' }),
      context,
    );
    expect(await expectError(response, 403, 'invalid-input')).toBe(
      'Only this site can use this API.',
    );
    expect(asked).toHaveLength(0);
  });
});

describe('the place-search budget', () => {
  it('has its own daily budget and client share, apart from Transitland', async () => {
    // 10 a day, 4 a day per client.
    const { context, asked, advance } = setup({ daily: 10 });
    const share = Math.floor(10 * CLIENT_DAILY_SHARE);
    for (let i = 0; i < share; i++) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      const response = await handlePlaces(from('1.1.1.1', `/api/places?text=town${i}`), context);
      expect(response.status).toBe(200);
    }
    const limited = await handlePlaces(from('1.1.1.1', '/api/places?text=more'), context);
    expect(await expectError(limited, 429, 'rate-limited')).toBe(PLACES_BUDGET_MESSAGES.client);
    // A cached search still works; Transitland's budget is untouched.
    expect((await handlePlaces(from('1.1.1.1', '/api/places?text=town0'), context)).status).toBe(
      200,
    );
    expect(
      (await handleNetworks(from('1.1.1.1', '/api/networks?search=bvg'), context)).status,
    ).toBe(200);
    // Others use the rest of the day; then everyone gets the daily notice.
    for (let i = 0; i < 10 - share; i++) {
      advance(1000); // past everyone's bucket (5 a second)
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      const response = await handlePlaces(from(`2.2.2.${i}`, `/api/places?text=city${i}`), context);
      expect(response.status).toBe(200);
    }
    const spent = await handlePlaces(from('3.3.3.3', '/api/places?text=last'), context);
    expect(await expectError(spent, 503, 'unavailable')).toBe(PLACES_BUDGET_MESSAGES.daily);
    expect(Number(spent.headers.get('retry-after'))).toBeGreaterThan(11 * 3600);
    expect(asked.filter((u) => u.hostname === 'api.geoapify.com')).toHaveLength(10);
  });

  it('allows about 5 searches a second from everyone together', async () => {
    const { context } = setup();
    const statuses = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        handlePlaces(from(`4.4.4.${i}`, `/api/places?text=burst${i}`), context).then(
          (r) => r.status,
        ),
      ),
    );
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });
});
