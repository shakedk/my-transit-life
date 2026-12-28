import { z } from "zod";

const required = (what: string) =>
  z.string({ error: `is missing (${what})` }).min(1, `is empty (${what})`);

/** Values the browser needs. Next inlines them at build time. */
export const PublicEnvSchema = z.object({
  NEXT_PUBLIC_MAPBOX_TOKEN: required("Mapbox public token, pk.…"),
  NEXT_PUBLIC_FIREBASE_API_KEY: required("Firebase web app config"),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: required("Firebase web app config"),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: required("Firebase web app config"),
  NEXT_PUBLIC_FIREBASE_APP_ID: required("Firebase web app config"),
});

const SERVICE_ACCOUNT_VARS = [
  "SERVICE_ACCOUNT_PROJECT_ID",
  "SERVICE_ACCOUNT_CLIENT_EMAIL",
  "SERVICE_ACCOUNT_PRIVATE_KEY",
] as const;

/** Values only the server reads. */
export const ServerEnvSchema = z
  .object({
    TRANSIT_API_KEY: z.string().optional(),
    SERVICE_ACCOUNT_PROJECT_ID: z.string().optional(),
    SERVICE_ACCOUNT_CLIENT_EMAIL: z.string().optional(),
    SERVICE_ACCOUNT_PRIVATE_KEY: z.string().optional(),
  })
  .refine(
    (env) => {
      const set = SERVICE_ACCOUNT_VARS.filter((name) => env[name]);
      return set.length === 0 || set.length === SERVICE_ACCOUNT_VARS.length;
    },
    {
      message: `set all of ${SERVICE_ACCOUNT_VARS.join(", ")}, or none (then the server uses Application Default Credentials)`,
    },
  );

/**
 * Checks the environment. Returns a readable list of problems, empty when
 * all is well.
 */
export function findEnvProblems(env: Record<string, string | undefined>) {
  const problems: string[] = [];
  for (const schema of [PublicEnvSchema, ServerEnvSchema]) {
    const result = schema.safeParse(env);
    if (!result.success) {
      for (const issue of result.error.issues) {
        const name = issue.path.join(".");
        problems.push(name ? `${name} ${issue.message}` : issue.message);
      }
    }
  }
  return problems;
}

/** Throws with every problem when the environment is incomplete. */
export function assertEnv(env: Record<string, string | undefined>) {
  const problems = findEnvProblems(env);
  if (problems.length > 0) {
    throw new Error(
      `The app's configuration is incomplete (see .env.example):\n- ${problems.join("\n- ")}`,
    );
  }
}

/** The public values, read so that Next can inline them in the browser. */
export const publicEnv = {
  mapboxToken: process.env.NEXT_PUBLIC_MAPBOX_TOKEN,
  firebase: {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  },
};
