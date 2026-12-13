import { afterEach, describe, expect, it } from 'vitest';
import {
  checkMapboxToken,
  MAPBOX_CHECK_URL,
  mapboxNote,
  mapboxStatusNow,
  resetMapboxChecks,
  usableMapboxToken,
} from './mapbox-token';

/** A fake fetch answering `status`, counting its calls and keeping the URLs asked. */
function fakeFetch(answer: number | Error) {
  const calls: string[] = [];
  const fetch = (input: string): Promise<Response> => {
    calls.push(input);
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(new Response('{}', { status: answer }));
  };
  return { fetch, calls };
}

afterEach(() => resetMapboxChecks());

describe('checkMapboxToken', () => {
  it('needs no request without a token, and refuses secret tokens', async () => {
    const { fetch, calls } = fakeFetch(200);
    expect(await checkMapboxToken(null, { fetch })).toEqual({ state: 'missing' });
    expect(await checkMapboxToken('', { fetch })).toEqual({ state: 'missing' });
    expect((await checkMapboxToken('sk.secret', { fetch })).state).toBe('rejected');
    expect(calls).toEqual([]);
  });

  it('accepts a token Mapbox serves a style for, with one request', async () => {
    const { fetch, calls } = fakeFetch(200);
    expect(mapboxStatusNow('pk.good')).toEqual({ state: 'checking' });
    const [a, b] = await Promise.all([
      checkMapboxToken('pk.good', { fetch }),
      checkMapboxToken('pk.good', { fetch }),
    ]);
    expect(a).toEqual({ state: 'valid' });
    expect(b).toEqual({ state: 'valid' });
    expect(await checkMapboxToken('pk.good', { fetch })).toEqual({ state: 'valid' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.startsWith(`${MAPBOX_CHECK_URL}?access_token=`)).toBe(true);
    expect(usableMapboxToken('pk.good')).toBe('pk.good');
  });

  it('marks a revoked (401) or disallowed (403) token unavailable, for good', async () => {
    const revoked = fakeFetch(401);
    const status = await checkMapboxToken('pk.revoked', { fetch: revoked.fetch });
    expect(status.state).toBe('rejected');
    expect(mapboxNote(status)).toMatch(/401/);
    expect(usableMapboxToken('pk.revoked')).toBeNull();
    await checkMapboxToken('pk.revoked', { fetch: revoked.fetch });
    expect(revoked.calls).toHaveLength(1);

    const elsewhere = await checkMapboxToken('pk.elsewhere', { fetch: fakeFetch(403).fetch });
    expect(elsewhere.state).toBe('rejected');
    expect(mapboxNote(elsewhere)).toMatch(/not allowed on this site/);
  });

  it('asks again after a network failure or a server error', async () => {
    const offline = fakeFetch(new TypeError('Failed to fetch'));
    expect((await checkMapboxToken('pk.later', { fetch: offline.fetch })).state).toBe(
      'unreachable',
    );
    expect(mapboxStatusNow('pk.later').state).toBe('unreachable');
    expect(usableMapboxToken('pk.later')).toBeNull();
    const back = fakeFetch(200);
    expect(await checkMapboxToken('pk.later', { fetch: back.fetch })).toEqual({ state: 'valid' });
    expect(back.calls).toHaveLength(1);

    expect((await checkMapboxToken('pk.busy', { fetch: fakeFetch(503).fetch })).state).toBe(
      'unreachable',
    );
  });

  it('encodes the token in the query', async () => {
    const { fetch, calls } = fakeFetch(200);
    await checkMapboxToken('pk.a&b=c', { fetch });
    expect(calls[0]).toBe(`${MAPBOX_CHECK_URL}?access_token=pk.a%26b%3Dc`);
  });
});

describe('mapboxNote', () => {
  it('is quiet unless Mapbox is unavailable', () => {
    expect(mapboxNote({ state: 'missing' })).toBeNull();
    expect(mapboxNote({ state: 'checking' })).toBeNull();
    expect(mapboxNote({ state: 'valid' })).toBeNull();
    expect(mapboxNote({ state: 'unreachable', reason: 'Offline.' })).toMatch(/unavailable/);
  });
});
