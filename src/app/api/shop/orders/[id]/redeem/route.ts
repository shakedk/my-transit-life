// POST /api/shop/orders/<id>/redeem: the free phase's invite code and shipping address.
import { handleRedeem } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleRedeem(request, shopContext(), (await params).id);
}
