// GET /api/area: the transit systems in a map area (see src/server/handlers.ts for the
// parameters). Server-only: the key never leaves src/server.
import { apiContext } from '@/server/context';
import { handleArea } from '@/server/handlers';

export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return handleArea(request, apiContext());
}
