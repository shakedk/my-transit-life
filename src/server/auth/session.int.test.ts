import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAuth, signUp } from "../testing/emulators";

vi.mock("server-only", () => ({}));
const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined,
  }),
}));
const session = await import("./session");

beforeEach(async () => {
  cookieJar.clear();
  await clearAuth();
});

describe("sessions on the Auth emulator", () => {
  it("turns a fresh ID token into a session cookie that identifies the user", async () => {
    const { uid, idToken } = await signUp("ann@example.com");
    cookieJar.set(
      session.SESSION_COOKIE,
      await session.createSessionCookie(idToken),
    );
    expect(await session.getSessionUser()).toMatchObject({
      uid,
      email: "ann@example.com",
    });
  });

  it("refuses a forged token", async () => {
    await expect(
      session.createSessionCookie("not-a-token"),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("treats a revoked session as signed out", async () => {
    const { uid, idToken } = await signUp("bob@example.com");
    cookieJar.set(
      session.SESSION_COOKIE,
      await session.createSessionCookie(idToken),
    );
    // Revocation is per second: wait so the cookie is clearly older.
    await new Promise((r) => setTimeout(r, 1100));
    await session.revokeSessions(uid);
    expect(await session.getSessionUser()).toBeNull();
  });
});
