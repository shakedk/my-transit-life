// GET /api/networks: the Transitland proxy (see src/server/handlers.ts for the parameters).
// Agent A (data) owns src/app/api. Server-only: the key never leaves src/server.
import { apiContext } from '@/server/context';
import { handleNetworks } from '@/server/handlers';

export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return handleNetworks(request, apiContext());
}
