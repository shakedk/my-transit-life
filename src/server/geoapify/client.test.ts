import { describe, expect, it, vi } from 'vitest';
import { networkFailure, urlOf } from '../transitland/test-fixtures';
import {
  createGeoapifyClient,
  errorForStatus,
  GEOAPIFY_BASE_URL,
  type GeoapifyParams,
} from './client';

const KEY = 'geoapify-key-do-not-log-1234';

type Fetch = typeof fetch;

function setup(respond: (url: URL, init: RequestInit | undefined) => Response | Promise<Response>) {
  const logs: string[] = [];
  const fetchMock = vi.fn<Fetch>((input, init) => Promise.resolve(respond(urlOf(input), init)));
  const client = createGeoapifyClient({
    apiKey: KEY,
    fetch: fetchMock,
    timeoutMs: 50,
    maxBytes: 10_000,
    log: (message) => logs.push(message),
  });
  return { client, fetchMock, logs };
}

/** Never answers until the request is aborted (by the client's timeout). */
function hang(_url: URL, init: RequestInit | undefined): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });
}

describe('Geoapify client', () => {
  it('refuses unknown endpoints and parameters before calling out', async () => {
    const { client, fetchMock } = setup(() => Response.json({}));
    const endpoints = [
      '',
      'search',
      'reverse',
      '../autocomplete',
      'autocomplete?x',
      'autocomplete/1',
    ];
    const errors = await Promise.all(endpoints.map((e) => networkFailure(client.get(e))));
    expect(errors.map((e) => e.code)).toEqual(endpoints.map(() => 'invalid-input'));
    for (const name of ['apiKey', 'apikey', 'callback']) {
      const sneaky: Record<string, string> = { [name]: 'x' };
      const params: GeoapifyParams = sneaky;
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      expect((await networkFailure(client.get('autocomplete', params))).code).toBe('invalid-input');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls only the fixed host with the key as apiKey, encodes params, refuses redirects', async () => {
    const { client, fetchMock } = setup(() => Response.json({ results: [] }));
    expect(
      await client.get('autocomplete', { text: 'tel aviv & co=1', format: 'json', lang: 'de' }),
    ).toEqual({ results: [] });
    const [input, init] = fetchMock.mock.calls[0]!;
    const url = urlOf(input);
    expect(`${url.origin}${url.pathname}`).toBe(`${GEOAPIFY_BASE_URL}/autocomplete`);
    expect(url.origin).toBe('https://api.geoapify.com');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      text: 'tel aviv & co=1',
      format: 'json',
      lang: 'de',
      apiKey: KEY,
    });
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps HTTP statuses to safe errors', () => {
    expect(errorForStatus(401).code).toBe('unavailable');
    expect(errorForStatus(403).code).toBe('unavailable');
    expect(errorForStatus(429).code).toBe('rate-limited');
    expect(errorForStatus(504).code).toBe('timeout');
    expect(errorForStatus(500).code).toBe('upstream');
    expect(errorForStatus(400).message).toBe(
      'Place search had a problem (HTTP 400). Try again later.',
    );
  });

  it('drops an error body unread (it may echo the key) and says to check the key on 401', async () => {
    const { client, logs } = setup(
      () => new Response(`{"message":"Invalid apiKey ${KEY}"}`, { status: 401 }),
    );
    const error = await networkFailure(client.get('autocomplete', { text: 'x' }));
    expect(error.code).toBe('unavailable');
    expect(error.message).not.toContain(KEY);
    expect(logs).toEqual(['autocomplete: HTTP 401 (check GEOAPIFY_API_KEY)']);
  });

  it('reports junk, timeouts, network failures and oversized answers safely', async () => {
    const junk = setup(() => new Response('<html>oops</html>'));
    expect((await networkFailure(junk.client.get('autocomplete'))).code).toBe('upstream');
    const slow = setup(hang);
    expect((await networkFailure(slow.client.get('autocomplete'))).code).toBe('timeout');
    const down = setup(() => {
      throw new TypeError(`fetch failed ${GEOAPIFY_BASE_URL}?apiKey=${KEY}`);
    });
    const failed = await networkFailure(down.client.get('autocomplete'));
    expect(failed.code).toBe('upstream');
    expect(failed.message).not.toContain(KEY);
    const big = setup(() => new Response('x'.repeat(20_000)));
    expect((await networkFailure(big.client.get('autocomplete'))).code).toBe('upstream');
    const logs = [...junk.logs, ...slow.logs, ...down.logs, ...big.logs].join('\n');
    expect(logs).not.toContain(KEY);
    expect(logs).not.toContain('https://');
    expect(big.logs).toEqual(['autocomplete: answer too large or cut off']);
  });
});
