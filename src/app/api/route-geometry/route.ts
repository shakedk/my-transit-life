// GET /api/route-geometry: the Transitland proxy (see src/server/handlers.ts for the parameters).
// Agent A (data) owns src/app/api. Server-only: the key never leaves src/server.
import { apiContext } from '@/server/context';
import { handleRouteGeometry } from '@/server/handlers';

export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return handleRouteGeometry(request, apiContext());
}
