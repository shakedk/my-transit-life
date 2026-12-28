import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createSessionCookie,
  getSessionUser,
  revokeSessions,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  sessionCookieOptions,
} from "../../../src/server/auth/session";
import { assertSameOrigin, handle, readJson } from "../../../src/server/http";

const SignInSchema = z.object({ idToken: z.string().min(1) });

/** The signed-in user, or null. */
export function GET() {
  return handle(async () =>
    NextResponse.json({ user: await getSessionUser() }),
  );
}

/** Starts a session from a fresh Firebase ID token. */
export function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { idToken } = await readJson(request, SignInSchema);
    const cookie = await createSessionCookie(idToken);
    const response = new NextResponse(null, { status: 204 });
    response.cookies.set(SESSION_COOKIE, cookie, {
      ...sessionCookieOptions,
      maxAge: SESSION_MAX_AGE_SECONDS,
    });
    return response;
  });
}

/** Signs out: ends the user's sessions and clears the cookie. */
export function DELETE(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (user) await revokeSessions(user.uid);
    const response = new NextResponse(null, { status: 204 });
    response.cookies.set(SESSION_COOKIE, "", {
      ...sessionCookieOptions,
      maxAge: 0,
    });
    return response;
  });
}
