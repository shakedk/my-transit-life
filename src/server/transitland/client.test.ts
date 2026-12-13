import { describe, expect, it, vi } from 'vitest';
import {
  createTransitlandClient,
  errorForStatus,
  TRANSITLAND_BASE_URL,
  type UpstreamParams,
} from './client';
import { fixture, fixtureText, networkFailure, urlOf } from './test-fixtures';

const KEY = 'test-key-do-not-log-1234';

type Fetch = typeof fetch;

function setup(respond: (url: URL, init: RequestInit | undefined) => Response | Promise<Response>) {
  const logs: string[] = [];
  const fetchMock = vi.fn<Fetch>((input, init) => Promise.resolve(respond(urlOf(input), init)));
  const client = createTransitlandClient({
    apiKey: KEY,
    fetch: fetchMock,
    timeoutMs: 50,
    maxBytes: 1_000_000,
    log: (message) => logs.push(message),
  });
  return { client, fetchMock, logs };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Never answers until the request is aborted (by the client's timeout). */
function hang(_url: URL, init: RequestInit | undefined): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });
}

describe('Transitland client: requests', () => {
  it('refuses unknown endpoints and parameters before calling out', async () => {
    const { client, fetchMock } = setup(() => json({}));
    const endpoints = ['', 'stops', 'routes/abc', 'routes/1/trips', '../operators', 'feeds?x'];
    const errors = await Promise.all(endpoints.map((e) => networkFailure(client.get(e))));
    expect(errors.map((e) => e.code)).toEqual(endpoints.map(() => 'invalid-input'));
    const sneaky: Record<string, string> = { apikey: 'x' };
    const params: UpstreamParams = sneaky;
    expect((await networkFailure(client.get('operators', params))).code).toBe('invalid-input');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the key as a header (never in the URL), encodes params, refuses redirects', async () => {
    const { client, fetchMock } = setup(() => json(fixture('operatorsBvg')));
    const body = await client.get('routes', {
      operator_onestop_id: 'o-u33d-berlinerverkehrsbetriebe',
      feed_onestop_id: 'f-u3-günter~x',
      after: '174089380',
      limit: '100',
    });
    expect(body).toEqual(fixture('operatorsBvg'));
    const [input, init] = fetchMock.mock.calls[0]!;
    const url = urlOf(input);
    expect(`${url.origin}${url.pathname}`).toBe(`${TRANSITLAND_BASE_URL}/routes`);
    expect(url.searchParams.get('feed_onestop_id')).toBe('f-u3-günter~x');
    expect(url.href).not.toContain(KEY);
    expect(new Headers(init?.headers).get('apikey')).toBe(KEY);
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('allows one route by numeric id', async () => {
    const { client, fetchMock } = setup(() => json(fixture('bus100Detail')));
    await client.get('routes/174089541', { include_geometry: 'true' });
    expect(urlOf(fetchMock.mock.calls[0]![0]).href).toContain(
      '/routes/174089541?include_geometry=true',
    );
  });
});

describe('Transitland client: failures', () => {
  it('maps HTTP statuses to safe errors', () => {
    expect(errorForStatus(401).code).toBe('unavailable');
    expect(errorForStatus(403).code).toBe('unavailable');
    expect(errorForStatus(404).code).toBe('not-found');
    expect(errorForStatus(429).code).toBe('rate-limited');
    expect(errorForStatus(504).code).toBe('timeout');
    expect(errorForStatus(500).code).toBe('upstream');
    expect(errorForStatus(520).message).toContain('HTTP 520');
  });

  it('turns the recorded 401 into "unavailable" without its body, and logs no key', async () => {
    const body = fixtureText('error_401_no_apikey.txt').split('\n')[0]!;
    const { client, logs } = setup(() => new Response(body, { status: 401 }));
    const error = await networkFailure(client.get('operators', { search: 'bvg' }));
    expect(error.code).toBe('unavailable');
    expect(error.message).not.toContain('Unauthorized');
    expect(logs).toEqual(['operators: HTTP 401 (check TRANSITLAND_API_KEY)']);
  });

  it('reports a non-JSON answer (a 200 with junk, or a 520 page) as upstream', async () => {
    const junk = setup(() => new Response('error code: 520', { status: 200 }));
    expect((await networkFailure(junk.client.get('routes/1'))).code).toBe('upstream');
    expect(junk.logs).toEqual(['routes/:id: answer is not JSON']);
    const page = setup(() => new Response('error code: 520', { status: 520 }));
    const error = await networkFailure(page.client.get('routes'));
    expect(error.code).toBe('upstream');
    expect(error.message).not.toContain('error code');
  });

  it('times out', async () => {
    const { client, logs } = setup(hang);
    expect((await networkFailure(client.get('operators'))).code).toBe('timeout');
    expect(logs).toEqual(['operators: timed out after 50 ms']);
  });

  it('reports a network failure without details', async () => {
    const { client } = setup(() => {
      throw new TypeError(`fetch failed for ${TRANSITLAND_BASE_URL}?apikey=${KEY}`);
    });
    const error = await networkFailure(client.get('feeds'));
    expect(error.code).toBe('upstream');
    expect(error.message).not.toContain(KEY);
  });

  it('refuses an answer that is too large, declared or streamed', async () => {
    const declared = setup(
      () => new Response('{}', { headers: { 'content-length': String(5_000_000) } }),
    );
    expect((await networkFailure(declared.client.get('routes'))).code).toBe('upstream');
    const streamed = setup(() => new Response(JSON.stringify({ x: 'y'.repeat(1_100_000) })));
    expect((await networkFailure(streamed.client.get('routes'))).code).toBe('upstream');
  });

  it('never logs the key or a URL', async () => {
    const runs = [401, 404, 429, 500].map(async (status) => {
      const { client, logs } = setup(() => json({ error: KEY }, status));
      await networkFailure(client.get('operators', { search: 'x' }));
      return logs.join('\n');
    });
    for (const logs of await Promise.all(runs)) {
      expect(logs).not.toContain(KEY);
      expect(logs).not.toContain('http');
    }
  });
});
