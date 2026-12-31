import { describe, expect, it, vi } from 'vitest';
import { areaSystemListSchema } from '@/domain/area';
import {
  apiErrorSchema,
  networkListSchema,
  routeGeometrySchema,
  routeListSchema,
  stopListSchema,
} from '@/domain/network';
import { NO_KEY_MESSAGE, type ApiContext } from './api';
import { SHARED_CLIENT, type TrustProxy } from './client-address';
import { CLIENT_REQUEST_LIMIT, CLIENT_UPSTREAM_LIMIT, createApiContext } from './context';
import {
  handleArea,
  handleNetwork,
  handleNetworks,
  handleRouteGeometry,
  handleRoutes,
  handleStatus,
  handleStops,
  networkResponseSchema,
} from './handlers';
import { RateLimiter } from './rate-limit';
import { LICENSE_CHECK_NOTE } from './transitland/normalize';
import { fixture, urlOf } from './transitland/test-fixtures';
import { BUDGET_MESSAGES } from './upstream-budget';

// context.ts reads the key through a module marked `import 'server-only'` (a Next.js build
// marker with no code); outside Next it has to be stubbed.
vi.mock('server-only', () => ({}));

const KEY = 'handler-test-key-0000';
const BVG = 'o-u33d-berlinerverkehrsbetriebe';

/** A fake Transitland that answers from the recorded fixtures. */
function transitland(url: URL): Response {
  const path = url.pathname.replace('/api/v2/rest/', '');
  const id = url.searchParams.get('onestop_id');
  if (path === 'operators' && url.searchParams.has('bbox')) {
    return Response.json(fixture('operatorsBerlinArea'));
  }
  if (path === 'operators') return Response.json(fixture('operatorsBvg'));
  if (path === 'feeds' && id === 'f-delfi~de') return Response.json(fixture('feedDelfi'));
  if (path === 'feeds') return Response.json(fixture('feedVbb'));
  if (path === 'routes') {
    return Response.json(fixture(url.searchParams.has('after') ? 'routesLastPage' : 'routesPage1'));
  }
  if (path === 'routes/174089541') return Response.json(fixture('bus100Detail'));
  if (path === 'routes/500') return new Response('oops', { status: 500 });
  if (path === 'routes/504') throw new DOMException('timed out', 'TimeoutError');
  return new Response('{"error":"not found"}', { status: 404 });
}

/** Behind one proxy of ours, which appends the address it saw to X-Forwarded-For. */
const ONE_PROXY = { kind: 'hops', hops: 1 } as const;

function liveContext(
  options: {
    dailyBudget?: number;
    answer?: (url: URL) => Response;
    clientLimits?: boolean;
    trustProxy?: TrustProxy;
  } = {},
): {
  context: ApiContext;
  logs: string[];
  calls: () => number;
  /** Moves the context's clock on. */
  advance: (ms: number) => void;
} {
  const logs: string[] = [];
  let calls = 0;
  let time = Date.UTC(2026, 11, 9, 12); // noon UTC: no day ends during a test
  const { clientLimits } = options;
  const fetchMock = vi.fn<typeof fetch>((input) => {
    calls += 1;
    try {
      return Promise.resolve((options.answer ?? transitland)(urlOf(input)));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error('fetch failed'));
    }
  });
  const context = createApiContext({
    apiKey: KEY,
    fetch: fetchMock,
    log: (m) => logs.push(m),
    trustProxy: options.trustProxy ?? ONE_PROXY,
    now: () => time,
    ...(options.dailyBudget === undefined ? {} : { dailyBudget: options.dailyBudget }),
    ...(clientLimits === undefined ? {} : { clientLimits }),
  });
  return {
    context,
    logs,
    calls: () => calls,
    advance: (ms) => {
      time += ms;
    },
  };
}

const noKey = () => createApiContext({ apiKey: null, log: () => undefined, trustProxy: ONE_PROXY });
const get = (path: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { headers });
/** A request from `ip`, with a forged first hop the client added itself. */
const via = (ip: string, path = '/api/networks?search=x') =>
  get(path, { 'x-forwarded-for': `6.6.6.6, ${ip}` });
const errorCode = async (response: Response) =>
  apiErrorSchema.parse(await response.json()).error.code;

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const body = apiErrorSchema.parse(await response.json());
  expect(body.error.code).toBe(code);
  return body.error.message;
}

describe('GET /api/status', () => {
  it('says whether live data is configured, uncached', async () => {
    const off = handleStatus(noKey());
    expect(await off.json()).toEqual({ live: false, clientLimits: true });
    expect(off.headers.get('cache-control')).toBe('no-store');
    expect(await handleStatus(liveContext().context).json()).toEqual({
      live: true,
      clientLimits: true,
    });
    const dev = liveContext({ clientLimits: false }).context;
    expect(await handleStatus(dev).json()).toEqual({ live: true, clientLimits: false });
  });
});

describe('input checks (before the key check, so they answer the same with no key)', () => {
  const cases: [string, (r: Request, c: ApiContext) => Promise<Response>][] = [
    ['/api/networks', handleNetworks],
    ['/api/networks?search=', handleNetworks],
    ['/api/networks?search=a', handleNetworks],
    ['/api/networks?search=%20%20b%20', handleNetworks],
    [`/api/networks?search=${'x'.repeat(65)}`, handleNetworks],
    ['/api/networks?search=bv%00g', handleNetworks],
    ['/api/networks?search=bvg&search=mta', handleNetworks],
    ['/api/networks?search=bvg&apikey=x', handleNetworks],
    ['/api/network?id=bvg', handleNetwork],
    ['/api/network?id=r-u33d-m8', handleNetwork],
    ['/api/routes', handleRoutes],
    ['/api/routes?network=o-u33d-../../x', handleRoutes],
    ['/api/routes?network=o-u33d-bvg%2Fx', handleRoutes],
    ['/api/route-geometry?route=abc', handleRouteGeometry],
    ['/api/route-geometry?route=r-u33d-m8', handleRouteGeometry],
    ['/api/route-geometry?route=-1', handleRouteGeometry],
    ['/api/route-geometry?route=1234567890123456', handleRouteGeometry],
    ['/api/stops?route=1.5', handleStops],
    ['/api/stops?route=12&network=x', handleStops],
    ['/api/area', handleArea],
    ['/api/area?bbox=', handleArea],
    ['/api/area?bbox=13.35,52.49,13.45', handleArea],
    ['/api/area?bbox=13.35,52.49,13.45,52.54,1', handleArea],
    ['/api/area?bbox=13.35,52.49,13.45,abc', handleArea],
    ['/api/area?bbox=13.35,52.49,13.45,NaN', handleArea],
    ['/api/area?bbox=13.35,52.49,13.45,Infinity', handleArea],
    ['/api/area?bbox=1e1,52.49,13.45,52.54', handleArea],
    ['/api/area?bbox=13.45,52.49,13.35,52.54', handleArea],
    ['/api/area?bbox=13.35,52.54,13.45,52.49', handleArea],
    ['/api/area?bbox=13.35,52.49,13.35,52.54', handleArea],
    ['/api/area?bbox=13,52,14.5,52.5', handleArea],
    ['/api/area?bbox=13,52,13.5,53.5', handleArea],
    ['/api/area?bbox=0,85,0.5,85.5', handleArea],
    ['/api/area?bbox=-181,0,-180.5,0.5', handleArea],
    ['/api/area?bbox=13.35,52.49,13.45,52.54&bbox=0,0,1,1', handleArea],
    ['/api/area?bbox=13.35,52.49,13.45,52.54&limit=5', handleArea],
  ];

  it.each(cases)('refuses %s with 400', async (path, handler) => {
    const responses = await Promise.all(
      [noKey(), liveContext().context].map((context) => handler(get(path), context)),
    );
    expect(responses.map((r) => r.status)).toEqual([400, 400]);
    expect(await Promise.all(responses.map(errorCode))).toEqual(['invalid-input', 'invalid-input']);
  });
});

describe('without a key', () => {
  it.each([
    ['/api/networks?search=bvg', handleNetworks],
    [`/api/network?id=${BVG}`, handleNetwork],
    [`/api/routes?network=${BVG}`, handleRoutes],
    ['/api/route-geometry?route=174089541', handleRouteGeometry],
    ['/api/stops?route=174089541', handleStops],
    ['/api/area?bbox=13.35,52.49,13.45,52.54', handleArea],
  ] as const)('%s answers 503 "unavailable" so the client uses samples', async (path, handler) => {
    const message = await expectError(await handler(get(path), noKey()), 503, 'unavailable');
    expect(message).toBe(NO_KEY_MESSAGE);
  });
});

describe('with a key (fake Transitland)', () => {
  it('does not let anyone cache a route list that ignored a slow area', async () => {
    const { context } = liveContext({
      answer: (url) =>
        url.pathname.endsWith('/routes') && url.searchParams.has('bbox')
          ? new Response('', { status: 504 })
          : transitland(url),
    });
    const response = await handleRoutes(
      get(`/api/routes?network=${BVG}&bbox=13.33,52.48,13.47,52.55`),
      context,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect((await response.json()).areaIgnored).toBe(true);
  });

  it('lists only the routes in an area, with the box rounded outward to the grid', async () => {
    const seen: URL[] = [];
    const { context } = liveContext({
      answer: (url) => {
        seen.push(url);
        return transitland(url);
      },
    });
    const response = await handleRoutes(
      get(`/api/routes?network=${BVG}&bbox=34.741,32.031,34.819,32.119`),
      context,
    );
    expect(response.status).toBe(200);
    const routesCall = seen.find((url) => url.pathname.endsWith('/routes'));
    expect(routesCall?.searchParams.get('bbox')).toBe('34.74,32.03,34.82,32.12');
    expect(routesCall?.searchParams.get('limit')).toBe('1000');
    await expectError(
      await handleRoutes(get(`/api/routes?network=${BVG}&bbox=1,2,3`), context),
      400,
      'invalid-input',
    );
  });

  it('searches networks', async () => {
    const response = await handleNetworks(get('/api/networks?search=BVG'), liveContext().context);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/^public, max-age=3600, s-maxage=3600/u);
    const body = networkListSchema.parse(await response.json());
    expect(body.networks.map((n) => n.shortName)).toEqual(['BVG']);
  });

  it('gets one network with its license credit', async () => {
    const response = await handleNetwork(get(`/api/network?id=${BVG}`), liveContext().context);
    const { network, attributionComplete } = networkResponseSchema.parse(await response.json());
    expect(network.attribution).toContain('DELFI');
    expect(network.attribution).not.toContain(LICENSE_CHECK_NOTE);
    expect(attributionComplete).toBe(true);
    expect(response.headers.get('cache-control')).toMatch(/^public, max-age=3600, s-maxage=86400/u);
  });

  it('never lets anyone keep a credit it could not complete, and says so on it', async () => {
    let failing = true;
    const { context } = liveContext({
      answer: (url) =>
        failing && url.pathname.endsWith('/feeds')
          ? new Response('busy', { status: 503 })
          : transitland(url),
    });
    const degraded = await handleNetwork(get(`/api/network?id=${BVG}`), context);
    expect(degraded.status).toBe(200);
    expect(degraded.headers.get('cache-control')).toBe('private, no-store');
    const first = networkResponseSchema.parse(await degraded.json());
    expect(first.attributionComplete).toBe(false);
    expect(first.network.attribution).toContain(LICENSE_CHECK_NOTE);
    expect(first.network.attribution).toContain('https://www.transit.land/operators/');

    // The server keeps it only a few minutes (SERVER_TTL_MS.networkIncomplete): service tests.
    failing = false;
    const again = await handleNetwork(get(`/api/network?id=${BVG}`), context);
    expect(networkResponseSchema.parse(await again.json()).attributionComplete).toBe(false);
  });

  it('lists routes over two pages', async () => {
    const response = await handleRoutes(get(`/api/routes?network=${BVG}`), liveContext().context);
    const body = routeListSchema.parse(await response.json());
    expect(body.routes.length).toBeGreaterThan(100);
  });

  it('gets a route geometry and its stops', async () => {
    const { context } = liveContext();
    const geometry = await handleRouteGeometry(get('/api/route-geometry?route=174089541'), context);
    expect(routeGeometrySchema.parse(await geometry.json()).routeId).toBe('174089541');
    const stops = await handleStops(get('/api/stops?route=174089541'), context);
    expect(stopListSchema.parse(await stops.json()).stops).toHaveLength(38);
  });

  it('lists the systems in an area, local first, cached a day', async () => {
    const { context, calls } = liveContext();
    const response = await handleArea(get('/api/area?bbox=13.35,52.49,13.45,52.54'), context);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/^public, max-age=3600, s-maxage=86400/u);
    const { systems } = areaSystemListSchema.parse(await response.json());
    expect(systems.map((s) => s.scope)).toEqual([
      'local',
      'local',
      'local',
      'regional',
      'regional',
      'long-distance',
      'long-distance',
      'long-distance',
      'long-distance',
    ]);
    expect(systems[0]).toMatchObject({
      shortName: 'BVG',
      modes: ['subway', 'tram', 'bus', 'ferry'],
    });
    // A view inside the same 0.01° cells costs no upstream call.
    const again = await handleArea(get('/api/area?bbox=13.3512,52.4901,13.4488,52.5399'), context);
    expect(areaSystemListSchema.parse(await again.json()).systems).toEqual(systems);
    expect(calls()).toBe(1);
  });

  it('sends Transitland the area rounded outward to the 0.01° grid', async () => {
    const asked: URL[] = [];
    const { context } = liveContext({
      answer: (url) => {
        asked.push(url);
        return transitland(url);
      },
    });
    await handleArea(get('/api/area?bbox=-74.0012,40.7001,-73.9,40.8'), context);
    expect(asked.map((url) => url.searchParams.get('bbox'))).toEqual(['-74.01,40.70,-73.90,40.80']);
  });

  it('says how big an area may be', async () => {
    const response = await handleArea(get('/api/area?bbox=13,52,14.5,52.5'), noKey());
    expect(await expectError(response, 400, 'invalid-input')).toBe(
      'Bad request. bbox: The area is too big: zoom in to at most 1° each way',
    );
  });

  it('maps upstream failures to safe errors', async () => {
    const { context, logs } = liveContext();
    await expectError(await handleStops(get('/api/stops?route=404'), context), 404, 'not-found');
    const message = await expectError(
      await handleStops(get('/api/stops?route=500'), context),
      502,
      'upstream',
    );
    expect(message).not.toContain('oops');
    await expectError(await handleStops(get('/api/stops?route=504'), context), 504, 'timeout');
    expect(logs.join('\n')).not.toContain(KEY);
  });

  it('never puts the key in a response', async () => {
    const { context } = liveContext();
    const responses = await Promise.all([
      handleNetworks(get('/api/networks?search=bvg'), context),
      handleRoutes(get(`/api/routes?network=${BVG}`), context),
      handleStops(get('/api/stops?route=500'), context),
      handleArea(get('/api/area?bbox=13.35,52.49,13.45,52.54'), context),
    ]);
    const texts = await Promise.all(responses.map((response) => response.text()));
    expect(texts.join('\n')).not.toContain(KEY);
    const headers = responses.flatMap((response) => Array.from(response.headers.values()));
    expect(headers.join('\n')).not.toContain(KEY);
  });

  it('answers 502 with a generic message when something unexpected breaks', async () => {
    const logs: string[] = [];
    const broken: ApiContext = {
      service: {
        searchNetworks: () => Promise.reject(new TypeError(`boom ${KEY}`)),
        getNetwork: () => Promise.reject(new TypeError('boom')),
        listRoutes: () =>
          Promise.resolve([
            {
              id: 'not valid',
              onestopId: null,
              networkId: BVG,
              shortName: 'X',
              longName: '',
              mode: 'bus',
              color: null,
              textColor: null,
            },
          ]),
        listAreaRoutes: () => Promise.reject(new TypeError('boom')),
        getRouteGeometry: () => Promise.reject(new TypeError('boom')),
        listStops: () => Promise.reject(new TypeError('boom')),
        listAreaSystems: () => Promise.reject(new TypeError('boom')),
      },
      places: null,
      limiter: new RateLimiter({ capacity: 10, refillPerSecond: 1 }),
      trustProxy: { kind: 'none' },
      log: (m) => logs.push(m),
    };
    const crash = await handleNetworks(get('/api/networks?search=bvg'), broken);
    expect(await expectError(crash, 502, 'upstream')).not.toContain(KEY);
    // A body that fails our own contract is never sent.
    await expectError(
      await handleRoutes(get(`/api/routes?network=${BVG}`), broken),
      502,
      'upstream',
    );
    expect(logs).toEqual(['unexpected TypeError', 'response failed its schema at routes.0.id']);
  });
});

describe('requests from other sites', () => {
  it('refuses cross-site and same-site requests before any limit or upstream call', async () => {
    const { context, calls } = liveContext();
    for (const site of ['cross-site', 'same-site']) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      const response = await handleNetworks(
        get('/api/networks?search=BVG', { 'sec-fetch-site': site }),
        context,
      );
      // oxlint-disable-next-line no-await-in-loop -- part of the same step
      const message = await expectError(response, 403, 'invalid-input');
      expect(message).toBe('Only this site can use this API.');
      expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    }
    expect(calls()).toBe(0);
  });

  it('refuses a cross-site area request too', async () => {
    const { context, calls } = liveContext();
    const response = await handleArea(
      get('/api/area?bbox=13.35,52.49,13.45,52.54', { 'sec-fetch-site': 'cross-site' }),
      context,
    );
    await expectError(response, 403, 'invalid-input');
    expect(calls()).toBe(0);
  });

  it('answers our own pages, typed URLs and clients that send no Sec-Fetch-Site', async () => {
    const { context } = liveContext();
    for (const headers of [{ 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'none' }, {}]) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      const response = await handleNetworks(get('/api/networks?search=BVG', headers), context);
      expect(response.status).toBe(200);
    }
  });

  it('marks every answer same-origin only (Cross-Origin-Resource-Policy)', async () => {
    const { context } = liveContext();
    const answers = [
      await handleNetworks(get('/api/networks?search=BVG'), context),
      await handleNetworks(get('/api/networks?search=x'), context),
      handleStatus(context),
    ];
    expect(answers.map((r) => r.status)).toEqual([200, 400, 200]);
    for (const response of answers) {
      expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    }
  });
});

describe('rate limit per client', () => {
  it('answers 429 with Retry-After after a burst, per address', async () => {
    const context = noKey();
    const burst = await Promise.all(
      Array.from({ length: 60 }, () => handleNetworks(via('1.1.1.1'), context)),
    );
    expect(burst.every((response) => response.status === 400)).toBe(true);
    const limited = await handleNetworks(via('1.1.1.1'), context);
    await expectError(limited, 429, 'rate-limited');
    expect(limited.headers.get('retry-after')).toBe('1');
    expect((await handleNetworks(via('2.2.2.2'), context)).status).toBe(400);
  });

  it('is not fooled by a forged first X-Forwarded-For hop', async () => {
    const context = noKey();
    for (let i = 0; i < 60; i++) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      await handleNetworks(
        get('/api/networks?search=x', { 'x-forwarded-for': `10.0.${i}.1, 1.1.1.1` }),
        context,
      );
    }
    const forged = get('/api/networks?search=x', { 'x-forwarded-for': '10.9.9.9, 1.1.1.1' });
    const response = await handleNetworks(forged, context);
    expect(response.status).toBe(429);
    await expectError(response, 429, 'rate-limited');
  });

  it('gives a whole IPv6 /64 one bucket', async () => {
    const context = noKey();
    for (let i = 0; i < 60; i++) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      await handleNetworks(via(`2001:db8:1:2:${i.toString(16)}::1`), context);
    }
    await expectError(
      await handleNetworks(via('2001:db8:1:2:ffff::9'), context),
      429,
      'rate-limited',
    );
    expect((await handleNetworks(via('2001:db8:1:3::1'), context)).status).toBe(400);
  });

  it('without a trusted proxy, applies no per-client limit (one script cannot block everyone)', async () => {
    const context = createApiContext({
      apiKey: null,
      log: () => undefined,
      trustProxy: { kind: 'none' },
    });
    for (let i = 0; i < CLIENT_REQUEST_LIMIT.capacity * 2; i++) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      expect((await handleNetworks(via('10.0.0.1'), context)).status).toBe(400);
    }
    expect(SHARED_CLIENT).toBe('shared');
  });

  it("without a trusted proxy, skips the client's upstream limits, but not the daily budget", async () => {
    const shared = liveContext({ dailyBudget: 10, trustProxy: { kind: 'none' } });
    expect(await sixRouteLists(shared.context)).toEqual([200, 200, 200, 200, 200, 503]);
    expect(shared.calls()).toBe(10);
  });
});

describe('upstream budget', () => {
  it('charges a client for upstream calls, not requests, and others still get through', async () => {
    const { context, calls, advance } = liveContext();
    // Each new network's route list reads two pages: two upstream calls for one request.
    for (let i = 0; i < CLIENT_UPSTREAM_LIMIT.capacity / 2; i++) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      const response = await handleRoutes(
        via('1.1.1.1', `/api/routes?network=o-u33d-n${i}`),
        context,
      );
      expect(response.status).toBe(200);
    }
    expect(calls()).toBe(CLIENT_UPSTREAM_LIMIT.capacity);
    const limited = await handleRoutes(via('1.1.1.1', '/api/routes?network=o-u33d-more'), context);
    expect(await expectError(limited, 429, 'rate-limited')).toBe(BUDGET_MESSAGES.client);
    expect(Number(limited.headers.get('retry-after'))).toBe(10);
    expect(calls()).toBe(CLIENT_UPSTREAM_LIMIT.capacity);
    // Cached answers cost nothing, so the same client still gets them.
    const cached = await handleRoutes(via('1.1.1.1', '/api/routes?network=o-u33d-n0'), context);
    expect(cached.status).toBe(200);
    // That burst also took everyone's; a second later another client gets through.
    advance(1000);
    expect((await handleStops(via('2.2.2.2', '/api/stops?route=999'), context)).status).toBe(404);
    // The first client gets one call every 10 s.
    advance(9000);
    expect((await handleStops(via('1.1.1.1', '/api/stops?route=998'), context)).status).toBe(404);
    await expectError(
      await handleStops(via('1.1.1.1', '/api/stops?route=997'), context),
      429,
      'rate-limited',
    );
  });

  it('charges a route list for every page it reads', async () => {
    const { context, calls } = liveContext();
    await handleRoutes(via('1.1.1.1', `/api/routes?network=${BVG}`), context);
    expect(calls()).toBe(2);
  });

  it('answers 503 with a notice once the daily budget is spent; cached answers still work', async () => {
    // 10 a day, 4 a day per client (CLIENT_DAILY_SHARE).
    const { context, calls } = liveContext({ dailyBudget: 10 });
    const routes = await handleRoutes(via('1.1.1.1', `/api/routes?network=${BVG}`), context);
    expect(routes.status).toBe(200);
    for (let i = 2; i <= 9; i++) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      const search = await handleNetworks(
        via(`2.2.2.${i}`, `/api/networks?search=bv${i}`),
        context,
      );
      expect(search.status).toBe(200);
    }
    const spent = await handleNetworks(via('3.3.3.3', '/api/networks?search=mta'), context);
    expect(await expectError(spent, 503, 'unavailable')).toBe(BUDGET_MESSAGES.daily);
    expect(Number(spent.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(calls()).toBe(10);
    const cached = await handleRoutes(via('3.3.3.3', `/api/routes?network=${BVG}`), context);
    expect(cached.status).toBe(200);
    expect(calls()).toBe(10);
  });
});

/** The statuses of six route lists (two upstream pages each) one client asks for in a row. */
async function sixRouteLists(context: ApiContext): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
    const response = await handleRoutes(
      via('1.1.1.1', `/api/routes?network=o-u33d-n${i}`),
      context,
    );
    statuses.push(response.status);
  }
  return statuses;
}

describe('the development server (clientLimits: false)', () => {
  it('never refuses a client for asking too often', async () => {
    const context = createApiContext({
      apiKey: null,
      log: () => undefined,
      trustProxy: { kind: 'none' },
      clientLimits: false,
    });
    for (let i = 0; i < CLIENT_REQUEST_LIMIT.capacity * 2; i++) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, like a script would
      expect((await handleNetworks(via('1.1.1.1'), context)).status).toBe(400);
    }
  });

  it("skips the client's upstream limits, but not the daily budget", async () => {
    // 10 calls a day: with client limits a client stops at its share (4 calls), here at the day.
    const limited = liveContext({ dailyBudget: 10 });
    expect(await sixRouteLists(limited.context)).toEqual([200, 200, 429, 429, 429, 429]);
    const dev = liveContext({ dailyBudget: 10, clientLimits: false });
    expect(await sixRouteLists(dev.context)).toEqual([200, 200, 200, 200, 200, 503]);
    expect(dev.calls()).toBe(10);
  });
});
