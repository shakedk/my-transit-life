// PUT /api/shop/orders/<id>/file: the print file (a PNG of the product's exact pixel size).
import { handleFile } from '@/server/shop/handlers';
import { shopContext } from '@/server/shop/context';
import { MAX_PRINT_FILE_BYTES } from '@/server/shop/service';

export const dynamic = 'force-dynamic';

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleFile(request, shopContext(), (await params).id, MAX_PRINT_FILE_BYTES);
}
