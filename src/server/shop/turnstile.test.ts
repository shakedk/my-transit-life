import { describe, expect, it, vi } from 'vitest';
import { SITEVERIFY_URL, turnstile } from './turnstile';

const answer =
  (body: unknown, status = 200) =>
  () =>
    Promise.resolve(Response.json(body, { status }));

describe('turnstile', () => {
  it('asks Cloudflare once and trusts only its success', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ success: true })));
    expect(await turnstile('secret', fetchMock).verify('token')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(SITEVERIFY_URL);
    const body = init?.body instanceof URLSearchParams ? init.body.toString() : null;
    expect(body).toBe('secret=secret&response=token');
  });

  it('says no on a failure, an error, a network problem or an empty token', async () => {
    expect(await turnstile('s', vi.fn(answer({ success: false }))).verify('t')).toBe(false);
    expect(await turnstile('s', vi.fn(answer({ success: true }, 500))).verify('t')).toBe(false);
    expect(
      await turnstile(
        's',
        vi.fn(() => Promise.reject(new Error('down'))),
      ).verify('t'),
    ).toBe(false);
    const fetchMock = vi.fn<typeof fetch>();
    expect(await turnstile('s', fetchMock).verify('')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
