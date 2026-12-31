// POST /api/events: analytics batches from the browser (src/server/analytics.ts).
import { analyticsContext, handleEvents } from '@/server/analytics';

export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return handleEvents(request, analyticsContext());
}
