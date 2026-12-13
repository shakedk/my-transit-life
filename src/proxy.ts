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
  // which allows no inline script at all.
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico).*)'],
};
