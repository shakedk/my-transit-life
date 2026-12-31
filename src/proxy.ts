// Next.js Proxy (the old "middleware"): runs before every request except static build files,
// and sends the Content Security Policy with a fresh nonce. Next reads the nonce from the
// request's policy header and puts it on its inline bootstrap scripts, so those run and no
// injected inline script can (see src/security/headers.ts).

import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy, createNonce } from '@/security/headers';

const dev = process.env['NODE_ENV'] !== 'production';

export function proxy(request: NextRequest): NextResponse {
  const policy = contentSecurityPolicy({ dev, nonce: createNonce() });
  // Whatever policy header the client sent is replaced: only ours names a nonce.
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = {
  // Static build files (scripts, styles, fonts, the braid worker) get next.config.ts's policy,
  // which allows no inline script at all. The shop's print-file upload skips the proxy too: Next
  // cuts request bodies that pass a proxy at 10 MB, and a print file is bigger (it answers JSON,
  // so it needs no page policy).
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|api/shop/orders/[^/]+/file$).*)'],
};
