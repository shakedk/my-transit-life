// GET /api/shop/orders/<id>: the order's public status.
import { handleOrder } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleOrder(request, shopContext(), (await params).id);
}
