// Agent A (data) owns src/app/api. PLACEHOLDER: the real handler validates `search` with zod,
// calls Transitland with the server-only key (src/server), caches, rate-limits and times out.

import type { ApiError } from '@/domain/network';

export function GET(): Response {
  const body: ApiError = {
    error: { code: 'unavailable', message: 'Live network search is not ready yet.' },
  };
  return Response.json(body, { status: 503 });
}
