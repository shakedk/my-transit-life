// POST /api/shop/orders/<id>/checkout: starts the payment; answers the payment page's URL.
import { handleCheckout } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleCheckout(request, shopContext(), (await params).id);
}
