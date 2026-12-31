// POST /api/shop/printful/webhook?secret=…: Printful's order updates (src/server/shop/webhook.ts).
import { handlePrintfulWebhook } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';

export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return handlePrintfulWebhook(request, shopContext());
}
