// The start-up check of the server's environment (src/instrumentation.ts runs it once). Every
// variable is optional (see .env.example), but a value that is set must be valid: the readers in
// context.ts, client-address.ts and friends fall back to a default on a bad value, so a typo
// would otherwise change the app's behavior with no message. Never put a value in a message:
// some are secrets.
import { z } from 'zod';
import { MAX_HOPS } from './client-address';

/** Unset, or blank after trimming (`KEY=` in .env.local), counts as not set. */
function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }, schema.optional());
}

const flag = z.enum(['0', '1'], { error: 'must be 0 or 1' });

export const ServerEnvSchema = z.object({
  TRANSITLAND_API_KEY: optional(z.string()),
  TRANSITLAND_DAILY_BUDGET: optional(
    z.string().regex(/^[0-9]{1,9}$/u, { error: 'must be a whole number of calls per day' }),
  ),
  GEOAPIFY_API_KEY: optional(z.string()),
  GEOAPIFY_DAILY_BUDGET: optional(
    z.string().regex(/^[0-9]{1,9}$/u, { error: 'must be a whole number of calls per day' }),
  ),
  TRUST_PROXY: optional(
    z
      .string()
      .refine(
        (value) =>
          /^none$/iu.test(value) ||
          (/^[0-9]+$/u.test(value) && Number(value) >= 1 && Number(value) <= MAX_HOPS),
        { error: `must be none or a proxy count from 1 to ${MAX_HOPS}` },
      ),
  ),
  TRANSIT_LIFE_DEV_PAGES: optional(flag),
  // The shop (docs/v2/SHOP.md): off unless 1. Fake providers only, for now.
  SHOP_ENABLED: optional(flag),
  SHOP_MODE: optional(z.enum(['paid', 'free'], { error: 'must be paid or free' })),
  SHOP_INVITES_FILE: optional(z.string().max(500)),
  SHOP_STORE: optional(z.enum(['memory', 'firestore'], { error: 'must be memory or firestore' })),
  PRINTFUL_API_TOKEN: optional(z.string()),
  PRINTFUL_WEBHOOK_SECRET: optional(
    z
      .string()
      .min(24, { error: 'must be at least 24 characters (pnpm shop:printful-webhook makes one)' }),
  ),
  PRINT_FILES_BUCKET: optional(
    z.string().regex(/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/u, { error: 'must be a bucket name' }),
  ),
  TURNSTILE_SECRET_KEY: optional(z.string()),
  SITE_URL: optional(
    z.url({
      protocol: /^https?$/u,
      error: 'must be the site origin, such as https://transitlife.co',
    }),
  ),
  // Analytics (docs/v2/ANALYTICS.md): events go to PostHog through /api/events.
  POSTHOG_PROJECT_KEY: optional(z.string().max(200)),
  POSTHOG_HOST: optional(
    z.url({
      protocol: /^https$/u,
      error: 'must be an https origin, such as https://eu.i.posthog.com',
    }),
  ),
  TRANSITLAND_ALLOW_BODS: optional(flag),
});

/** One line per problem ("TRUST_PROXY must be …"), empty when the environment is valid. */
export function findEnvProblems(env: Readonly<Record<string, string | undefined>>): string[] {
  const result = ServerEnvSchema.safeParse(env);
  if (result.success) return [];
  return result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`);
}

/** Throws with every problem. Next logs them; `next dev` stops, `next start` answers 500. */
export function assertEnv(env: Readonly<Record<string, string | undefined>>): void {
  const problems = findEnvProblems(env);
  if (problems.length > 0) {
    throw new Error(
      `The server's environment has invalid values (see .env.example):\n- ${problems.join('\n- ')}`,
    );
  }
}
