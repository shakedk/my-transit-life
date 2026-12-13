// Agent A (data) owns src/server. Server-only code: import it only from src/app/api route
// handlers. Never import it from a client component, never log the key, never NEXT_PUBLIC_.
// oxlint-disable-next-line import/no-unassigned-import -- Next's marker: a build error if a client component imports this
import 'server-only';

/** The Transitland API key from the server's environment, or null when it is not set. */
export function transitlandKey(): string | null {
  const key = process.env['TRANSITLAND_API_KEY']?.trim();
  return key ? key : null;
}
