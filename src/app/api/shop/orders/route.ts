// POST /api/shop/orders: a new order (bot check, license check) and where to upload its file.
import { handleCreateOrder } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';

export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return handleCreateOrder(request, shopContext());
}
