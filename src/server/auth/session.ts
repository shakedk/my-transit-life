import "server-only";
import { getAuth } from "firebase-admin/auth";
import { cookies } from "next/headers";
import { getAdminApp } from "../db";
import { HttpError } from "../http";

/** Firebase Hosting and App Hosting forward only a cookie with this name. */
export const SESSION_COOKIE = "__session";
export const SESSION_MAX_AGE_SECONDS = 5 * 24 * 60 * 60;
/** A sign-in older than this can't start a session (Firebase's advice). */
const MAX_SIGN_IN_AGE_SECONDS = 5 * 60;

export interface SessionUser {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
}

const auth = () => getAuth(getAdminApp());

/**
 * Checks a fresh Firebase ID token and returns a session cookie value.
 * Throws HttpError 401 for a bad or old token.
 */
export async function createSessionCookie(idToken: string): Promise<string> {
  let decoded: Awaited<ReturnType<ReturnType<typeof auth>["verifyIdToken"]>>;
  try {
    decoded = await auth().verifyIdToken(idToken, true);
  } catch {
    throw new HttpError(401, "invalid sign-in token");
  }
  const signInAge = Date.now() / 1000 - decoded.auth_time;
  if (signInAge > MAX_SIGN_IN_AGE_SECONDS) {
    throw new HttpError(401, "sign in again");
  }
  return auth().createSessionCookie(idToken, {
    expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
  });
}

/** The signed-in user, or null. Revoked sessions count as signed out. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!value) return null;
  try {
    const claims = await auth().verifySessionCookie(value, true);
    return {
      uid: claims.uid,
      email: claims.email,
      name: claims.name as string | undefined,
      picture: claims.picture,
    };
  } catch {
    return null;
  }
}

/** The signed-in user. Throws HttpError 401 when nobody is signed in. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "sign in first");
  return user;
}

/** Ends all of a user's sessions on every device. */
export async function revokeSessions(uid: string): Promise<void> {
  await auth().revokeRefreshTokens(uid);
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};
