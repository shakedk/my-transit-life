// Cloudflare Turnstile, the bot check on order creation (docs/v2/SHOP.md, "Bot protection"):
// the browser's widget gives a token, and the server asks Cloudflare once if it is good.

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export interface TurnstileCheck {
  /** True when Cloudflare says the token is good (each token works once). */
  verify(token: string): Promise<boolean>;
}

/** The real check with the server's secret key. A network failure counts as "no". */
export function turnstile(secret: string, fetchFn: typeof fetch = fetch): TurnstileCheck {
  return {
    async verify(token) {
      if (!token) return false;
      try {
        const response = await fetchFn(SITEVERIFY_URL, {
          method: 'POST',
          body: new URLSearchParams({ secret, response: token }),
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        });
        if (!response.ok) return false;
        const body: unknown = await response.json();
        return (
          typeof body === 'object' && body !== null && 'success' in body && body.success === true
        );
      } catch {
        return false;
      }
    },
  };
}

/** No check: only with the fake providers, where nothing is sold. */
export const NO_TURNSTILE: TurnstileCheck = { verify: () => Promise.resolve(true) };
