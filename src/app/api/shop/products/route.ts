// GET /api/shop/products: what can be ordered, with prices (src/server/shop/products.ts).
import { handleProducts } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';

export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return handleProducts(request, shopContext());
}
