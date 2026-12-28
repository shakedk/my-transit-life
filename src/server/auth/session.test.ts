import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../db", () => ({ getAdminApp: () => ({}) }));

const now = () => Math.floor(Date.now() / 1000);
const adminAuth = {
  verifyIdToken: vi.fn(),
  createSessionCookie: vi.fn(),
  verifySessionCookie: vi.fn(),
  revokeRefreshTokens: vi.fn(),
};
vi.mock("firebase-admin/auth", () => ({ getAuth: () => adminAuth }));

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined,
  }),
}));

const { GET, POST, DELETE } = await import("../../../app/api/session/route");

const signIn = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request("http://test/api/session", {
      method: "POST",
      body: JSON.stringify(body),
      headers,
    }),
  );

beforeEach(() => {
  vi.resetAllMocks();
  cookieJar.clear();
});

describe("POST /api/session", () => {
  it("sets an httpOnly, SameSite=Lax session cookie for a fresh token", async () => {
    adminAuth.verifyIdToken.mockResolvedValue({ uid: "u1", auth_time: now() });
    adminAuth.createSessionCookie.mockResolvedValue("session-value");
    const res = await signIn({ idToken: "token" });
    expect(res.status).toBe(204);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("__session=session-value");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Max-Age=432000/);
    expect(adminAuth.verifyIdToken).toHaveBeenCalledWith("token", true);
  });

  it("refuses a bad token, an old sign-in, and a missing token", async () => {
    adminAuth.verifyIdToken.mockRejectedValueOnce(new Error("bad"));
    expect((await signIn({ idToken: "bad" })).status).toBe(401);

    adminAuth.verifyIdToken.mockResolvedValueOnce({
      uid: "u1",
      auth_time: now() - 3600,
    });
    expect((await signIn({ idToken: "old" })).status).toBe(401);

    expect((await signIn({})).status).toBe(400);
    expect(adminAuth.createSessionCookie).not.toHaveBeenCalled();
  });

  it("refuses a sign-in posted from another site", async () => {
    const res = await signIn(
      { idToken: "token" },
      { origin: "https://evil.example", host: "test" },
    );
    expect(res.status).toBe(403);
  });
});

describe("GET /api/session", () => {
  it("returns the user for a valid cookie, and null otherwise", async () => {
    cookieJar.set("__session", "good");
    adminAuth.verifySessionCookie.mockResolvedValueOnce({
      uid: "u1",
      email: "a@b.c",
      name: "Ann",
    });
    expect(await (await GET()).json()).toEqual({
      user: { uid: "u1", email: "a@b.c", name: "Ann" },
    });

    adminAuth.verifySessionCookie.mockRejectedValueOnce(new Error("revoked"));
    expect(await (await GET()).json()).toEqual({ user: null });

    cookieJar.clear();
    expect(await (await GET()).json()).toEqual({ user: null });
  });
});

describe("DELETE /api/session", () => {
  it("revokes the user's sessions and clears the cookie", async () => {
    cookieJar.set("__session", "good");
    adminAuth.verifySessionCookie.mockResolvedValue({ uid: "u1" });
    const res = await DELETE(
      new Request("http://test/api/session", { method: "DELETE" }),
    );
    expect(res.status).toBe(204);
    expect(adminAuth.revokeRefreshTokens).toHaveBeenCalledWith("u1");
    expect(res.headers.get("set-cookie")).toMatch(/__session=;.*Max-Age=0/i);
  });
});
