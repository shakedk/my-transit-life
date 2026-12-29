import { describe, expect, it, vi } from 'vitest';
import { NetworkError, type NetworkSummary, type RouteSummary } from '@/domain/network';
import { abortable, createLiveProvider, STATUS_RETRY_DELAYS_MS } from './live-provider';
import { requestUrl } from './test-samples';

const BVG = 'o-u33d-berlinerverkehrsbetriebe';

const network: NetworkSummary = {
  id: BVG,
  name: 'Berliner Verkehrsbetriebe',
  shortName: 'BVG',
  place: 'Berlin, Germany',
  source: 'transitland',
  attribution: 'Data source: DELFI e.V. Via Transitland (transit.land/terms).',
};
const route: RouteSummary = {
  id: '174089541',
  onestopId: 'r-u33d8-100',
  networkId: BVG,
  shortName: '100',
  longName: '',
  mode: 'bus',
  color: null,
  textColor: null,
};
const geometry = {
  routeId: '174089541',
  geometry: {
    type: 'MultiLineString',
    coordinates: [
      [
        [13.33, 52.5],
        [13.41, 52.52],
      ],
    ],
  },
};

/** A live provider over a fake /api that answers by path. */
function setup(
  answer: (url: URL, init?: RequestInit) => Response | Promise<Response>,
  options: { timeoutMs?: number } = {},
) {
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const url = new URL(requestUrl(input), 'http://app');
    return Promise.resolve(answer(url, init));
  });
  const sleeps: number[] = [];
  const provider = createLiveProvider({
    fetch: fetchMock,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    ...options,
  });
  return { provider, fetchMock, sleeps };
}

/** Never answers; rejects with the signal's reason when it aborts. */
function hang(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    signal?.addEventListener('abort', () => {
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    });
  });
}

async function failure(promise: Promise<unknown>): Promise<NetworkError> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof NetworkError))
    throw new Error(`Expected a NetworkError: ${String(error)}`);
  return error;
}

describe('live provider: input checks before any request', () => {
  it('refuses bad ids and too-long searches, and skips too-short ones', async () => {
    const { provider, fetchMock } = setup(() => Response.json({}));
    expect((await failure(provider.listRoutes('bvg'))).code).toBe('invalid-input');
    expect((await failure(provider.getNetwork('r-u33d-m8'))).code).toBe('invalid-input');
    expect((await failure(provider.getRouteGeometry('r-u33d-m8'))).code).toBe('invalid-input');
    expect((await failure(provider.listStops('12a'))).code).toBe('invalid-input');
    expect((await failure(provider.listNetworks('x'.repeat(65)))).code).toBe('invalid-input');
    expect(await provider.listNetworks(' b ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('live provider: answers', () => {
  it('calls our API with encoded query params and checks the answers', async () => {
    const { provider, fetchMock } = setup((url) => {
      switch (url.pathname) {
        case '/api/networks':
          return Response.json({ networks: [network] });
        case '/api/network':
          return Response.json({ network });
        case '/api/routes':
          return Response.json({ routes: [route] });
        case '/api/route-geometry':
          return Response.json(geometry);
        case '/api/stops':
          return Response.json({ stops: [] });
        default:
          return new Response('not found', { status: 404 });
      }
    });
    expect(await provider.listNetworks('Berlin U')).toEqual([network]);
    expect(await provider.getNetwork(BVG)).toEqual(network);
    expect(await provider.listRoutes(BVG)).toEqual([route]);
    expect((await provider.getRouteGeometry('174089541')).routeId).toBe('174089541');
    expect(await provider.listStops('174089541')).toEqual([]);
    const urls = fetchMock.mock.calls.map(([input]) => requestUrl(input));
    expect(urls).toEqual([
      '/api/networks?search=Berlin+U',
      `/api/network?id=${BVG}`,
      `/api/routes?network=${BVG}`,
      '/api/route-geometry?route=174089541',
      '/api/stops?route=174089541',
    ]);
  });

  it('does not keep a network whose credit the server could not complete', async () => {
    const partial = {
      ...network,
      attribution: 'Partial. Check the data license before printing: x',
    };
    const answers = [
      { network: partial, attributionComplete: false },
      { network, attributionComplete: true },
    ];
    let call = 0;
    const { provider, fetchMock } = setup(() => Response.json(answers[call++]));
    expect((await provider.getNetwork(BVG)).attribution).toContain('Check the data license');
    expect(await provider.getNetwork(BVG)).toEqual(network);
    expect(await provider.getNetwork(BVG)).toEqual(network);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps finished answers, so asking again makes no request', async () => {
    const { provider, fetchMock } = setup(() => Response.json({ routes: [route] }));
    await provider.listRoutes(BVG);
    await provider.listRoutes(BVG);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses answers that break the contract, or are for another route', async () => {
    const wrong = setup(() => Response.json({ routes: [{ id: 'x y' }] }));
    expect((await failure(wrong.provider.listRoutes(BVG))).code).toBe('upstream');
    const other = setup(() => Response.json({ ...geometry, routeId: '1' }));
    expect((await failure(other.provider.getRouteGeometry('174089541'))).code).toBe('upstream');
  });
});

describe('live provider: failures', () => {
  it("passes on the server's error code and message", async () => {
    const { provider } = setup(() =>
      Response.json(
        { error: { code: 'unavailable', message: 'No key on this server.' } },
        { status: 503 },
      ),
    );
    const error = await failure(provider.listRoutes(BVG));
    expect([error.code, error.message]).toEqual(['unavailable', 'No key on this server.']);
  });

  it('maps an error page without our body by its status, never to "unavailable"', async () => {
    const statuses = [
      [400, 'invalid-input'],
      [404, 'not-found'],
      [429, 'rate-limited'],
      [503, 'upstream'],
      [504, 'timeout'],
      [500, 'upstream'],
    ] as const;
    const codes = await Promise.all(
      statuses.map(async ([status]) => {
        const { provider } = setup(() => new Response('<html>oops</html>', { status }));
        return (await failure(provider.listStops('1'))).code;
      }),
    );
    expect(codes).toEqual(statuses.map(([, code]) => code));
  });

  it('gives up after its timeout with a timeout error', async () => {
    const { provider } = setup((_url, init) => hang(init), { timeoutMs: 20 });
    const error = await failure(provider.listRoutes(BVG));
    expect(error.code).toBe('timeout');
  });

  it('says the connection dropped when the body breaks off', async () => {
    const { provider } = setup(() => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"routes":['));
          controller.error(new TypeError('network error'));
        },
      });
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    });
    const error = await failure(provider.listRoutes(BVG));
    expect([error.code, error.message]).toEqual([
      'upstream',
      'The connection dropped while loading. Try again.',
    ]);
  });

  it('reports an unreachable server', async () => {
    const { provider } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    const error = await failure(provider.listStops('1'));
    expect(error.code).toBe('upstream');
    expect(error.message).toMatch(/could not reach/iu);
  });

  it('passes an abort on as an AbortError', async () => {
    const controller = new AbortController();
    const { provider } = setup(() => {
      controller.abort();
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });
    await expect(provider.listStops('1', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('live provider: liveStatus', () => {
  it('is available when the server has a key, asked once', async () => {
    const { provider, fetchMock } = setup(() => Response.json({ live: true }));
    expect(await provider.liveStatus()).toBe('available');
    expect(await provider.liveStatus()).toBe('available');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('is unavailable without a key or without an API (a 404 page), and remembers it', async () => {
    const off = setup(() => Response.json({ live: false }));
    const missing = setup(() => new Response('<html></html>', { status: 404 }));
    expect(await Promise.all([off.provider.liveStatus(), missing.provider.liveStatus()])).toEqual([
      'unavailable',
      'unavailable',
    ]);
    await off.provider.liveStatus();
    expect(off.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rides out a failed check: tries again with a backoff', async () => {
    let calls = 0;
    const { provider, sleeps } = setup(() =>
      ++calls === 1
        ? new Response('<html>502</html>', { status: 502 })
        : Response.json({ live: true }),
    );
    expect(await provider.liveStatus()).toBe('available');
    expect(calls).toBe(2);
    expect(sleeps).toEqual([STATUS_RETRY_DELAYS_MS[0]]);
  });

  it('says unreachable when every try fails, and asks again next time', async () => {
    let down = true;
    const { provider, fetchMock, sleeps } = setup(() =>
      down ? Promise.reject(new TypeError('Failed to fetch')) : Response.json({ live: true }),
    );
    expect(await provider.liveStatus()).toBe('unreachable');
    expect(fetchMock).toHaveBeenCalledTimes(STATUS_RETRY_DELAYS_MS.length + 1);
    expect(sleeps).toEqual([...STATUS_RETRY_DELAYS_MS]);
    down = false;
    expect(await provider.liveStatus()).toBe('available');
  });

  it("treats a platform's 503 page as a failed check, not as live data off", async () => {
    let calls = 0;
    const { provider } = setup(() =>
      ++calls <= STATUS_RETRY_DELAYS_MS.length + 1
        ? new Response('<html>busy</html>', { status: 503 })
        : Response.json({ live: true }),
    );
    expect(await provider.liveStatus()).toBe('unreachable');
    expect(await provider.liveStatus()).toBe('available');
  });

  it("one caller's abort neither decides nor cancels the check for the others", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { provider, fetchMock } = setup(async () => {
      await gate;
      return Response.json({ live: true });
    });
    const controller = new AbortController();
    const first = provider.liveStatus({ signal: controller.signal });
    const second = provider.liveStatus();
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    release();
    expect(await second).toBe('available');
    expect(await provider.liveStatus()).toBe('available');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).not.toBe(controller.signal);
  });
});

describe('abortable', () => {
  it('rejects at once for an aborted signal and passes values and errors through', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(abortable(Promise.resolve(1), controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(await abortable(Promise.resolve(2), new AbortController().signal)).toBe(2);
    await expect(
      abortable(Promise.reject(new Error('x')), new AbortController().signal),
    ).rejects.toThrow('x');
  });
});
