// GET /api/places: place search, the Geoapify proxy (see src/server/handlers.ts for the
// parameters). Server-only: the key never leaves src/server.
import { apiContext } from '@/server/context';
import { handlePlaces } from '@/server/handlers';

export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return handlePlaces(request, apiContext());
}
