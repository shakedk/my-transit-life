// POST /api/shop/orders/<id>/confirm: the buyer is back from the payment page.
import { handleConfirm } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleConfirm(request, shopContext(), (await params).id);
}
