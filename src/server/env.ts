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
  NEXT_PUBLIC_MAPBOX_TOKEN: optional(
    z
      .string()
      .startsWith('pk.', {
        error:
          'must be a public Mapbox token (pk.…). Next sends NEXT_PUBLIC_ values to every browser, so never use a secret token (sk.…) here',
      })
      .regex(/^[A-Za-z0-9._-]+$/u, {
        error:
          'has characters a Mapbox token never has (a space or #): is a comment or the next line joined to it?',
      }),
  ),
  TRANSITLAND_DAILY_BUDGET: optional(
    z.string().regex(/^[0-9]{1,9}$/u, { error: 'must be a whole number of calls per day' }),
  ),
  TRUST_PROXY: optional(
    z
      .string()
      .refine(
        (value) =>
          /^(vercel|none)$/iu.test(value) ||
          (/^[0-9]+$/u.test(value) && Number(value) >= 1 && Number(value) <= MAX_HOPS),
        { error: `must be vercel, none, or a proxy count from 1 to ${MAX_HOPS}` },
      ),
  ),
  TRANSIT_LIFE_DEV_PAGES: optional(flag),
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
