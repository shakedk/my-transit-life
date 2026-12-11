// GET /api/status → { live, clientLimits }: whether this server can fetch live Transitland data
// (has a key), and whether it limits each client (always, except on the development server).
// Agent A (data) owns src/app/api. The logic lives in src/server/handlers.ts.
import { apiContext } from '@/server/context';
import { handleStatus } from '@/server/handlers';

// Never prerendered at build time: the answer depends on the running server's environment.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return handleStatus(apiContext());
}
