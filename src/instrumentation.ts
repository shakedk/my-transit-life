// Next runs register() once when a server starts (`next dev`, `next start`), before it answers
// any request. If it throws, Next logs the error; `next dev` stops, `next start` answers 500.
export async function register(): Promise<void> {
  if (process.env['NEXT_RUNTIME'] !== 'nodejs') return;
  const { assertEnv } = await import('./server/env');
  assertEnv(process.env);
}
