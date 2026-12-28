import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeFirestore } from "../testing/fakeFirestore";

vi.mock("server-only", () => ({}));
let db = createFakeFirestore();
vi.mock("../db", () => ({ getDb: () => db }));
let currentUser: { uid: string } | null = { uid: "u1" };
vi.mock("../auth/session", async () => {
  const { HttpError } = await import("../http");
  return {
    getSessionUser: async () => currentUser,
    requireUser: async () => {
      if (!currentUser) throw new HttpError(401, "sign in first");
      return currentUser;
    },
  };
});
vi.spyOn(console, "error").mockImplementation(() => {});

const { POST } = await import("../../../app/api/posters/route");
const { GET, PUT, DELETE } = await import(
  "../../../app/api/posters/[id]/route"
);
const { findLegacyPosterId, listPostersOf } = await import("./repository");

const request = (body: unknown, init: RequestInit = {}) =>
  new Request("http://test/api/posters", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const VALID = { layout: "posterGeoLogo", routeId: "tflVictoria" };

async function createPoster(body: unknown = VALID) {
  const res = await POST(request(body));
  expect(res.status).toBe(201);
  return (await res.json()).id as string;
}
const put = (id: string, body: string) =>
  PUT(new Request("http://test", { method: "PUT", body }), ctx(id));

beforeEach(() => {
  db = createFakeFirestore();
  currentUser = { uid: "u1" };
});

describe("POST /api/posters", () => {
  it("creates a poster owned by the user, with only the allowed fields", async () => {
    const id = await createPoster({ ...VALID, evil: 1 });
    const stored = db.dump("posters")[id];
    expect(stored).toMatchObject({ ...VALID, ownerId: "u1" });
    expect(stored).not.toHaveProperty("evil");
    expect(stored).not.toHaveProperty("slug");
  });

  it("creates a new poster every time, so a user can have several of one route", async () => {
    expect(await createPoster()).not.toBe(await createPoster());
  });

  it("stores the layout's canonical name", async () => {
    const id = await createPoster({ ...VALID, layout: "PosterGeoLogo" });
    expect(db.dump("posters")[id]).toHaveProperty("layout", "posterGeoLogo");
  });

  it("needs a signed-in user", async () => {
    currentUser = null;
    expect((await POST(request(VALID))).status).toBe(401);
  });

  it("rejects an unknown layout, an unsafe route, a route without a design, and bad JSON", async () => {
    expect((await POST(request({ ...VALID, layout: "nope" }))).status).toBe(
      400,
    );
    expect((await POST(request({ ...VALID, routeId: "../x" }))).status).toBe(
      400,
    );
    expect(
      (await POST(request({ ...VALID, routeId: "berlin100" }))).status,
    ).toBe(400);
    expect((await POST(request("{not json"))).status).toBe(400);
    expect(db.dump("posters")).toEqual({});
  });

  it("refuses a body over the size limit and a write from another site", async () => {
    const big = JSON.stringify({ ...VALID, pad: "a".repeat(300_000) });
    expect((await POST(request(big))).status).toBe(413);
    const crossSite = request(VALID, {
      headers: { origin: "https://evil.example", host: "test" },
    });
    expect((await POST(crossSite)).status).toBe(403);
  });
});

describe("/api/posters/[id]", () => {
  it("GET returns the poster to anyone, or 404", async () => {
    const id = await createPoster();
    currentUser = null;
    const res = await GET(new Request("http://test"), ctx(id));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ...VALID, ownerId: "u1" });
    expect((await GET(new Request("http://test"), ctx("missing"))).status).toBe(
      404,
    );
    expect((await GET(new Request("http://test"), ctx("../x"))).status).toBe(
      404,
    );
  });

  it("PUT merges nested maps and answers with 204", async () => {
    const id = await createPoster();
    expect(
      (await put(id, '{"stops":{"s1":{"label_lat":1,"toDisplay":true}}}'))
        .status,
    ).toBe(204);
    expect((await put(id, '{"stops":{"s1":{"label_lat":2}}}')).status).toBe(
      204,
    );
    expect(db.dump("posters")[id]).toMatchObject({
      stops: { s1: { label_lat: 2, toDisplay: true } },
    });
  });

  it("PUT accepts only stops, patterns and elements", async () => {
    const id = await createPoster();
    expect((await put(id, '{"elements":{"logo":{"x":1,"y":2}}}')).status).toBe(
      204,
    );
    expect((await put(id, '{"ownerId":"u2"}')).status).toBe(400);
    expect((await put(id, '{"posterID":"x"}')).status).toBe(400);
    expect((await put(id, '{"stops":{"s1":{"label_lat":"1"}}}')).status).toBe(
      400,
    );
  });

  it("PUT and DELETE need a session and the owner", async () => {
    const id = await createPoster();
    currentUser = null;
    expect((await put(id, "{}")).status).toBe(401);
    currentUser = { uid: "u2" };
    expect((await put(id, "{}")).status).toBe(403);
    expect((await DELETE(new Request("http://test"), ctx(id))).status).toBe(
      403,
    );
    expect(db.dump("posters")[id]).toBeDefined();
  });

  it("nobody can change a poster without an owner (until it is migrated)", async () => {
    await db
      .collection("posters")
      .doc("legacy")
      .set({ posterType: "posterGeoLogo", routeID: "r1" });
    expect((await put("legacy", "{}")).status).toBe(403);
  });

  it("DELETE removes the poster, then 404s", async () => {
    const id = await createPoster();
    expect((await DELETE(new Request("http://test"), ctx(id))).status).toBe(
      204,
    );
    expect((await DELETE(new Request("http://test"), ctx(id))).status).toBe(
      404,
    );
  });
});

describe("repository", () => {
  it("lists only the user's posters, newest change first", async () => {
    const older = await createPoster();
    await new Promise((r) => setTimeout(r, 5));
    const newer = await createPoster();
    currentUser = { uid: "u2" };
    await createPoster();
    const mine = await listPostersOf("u1");
    expect(mine.map((p) => p.id)).toEqual([newer, older]);
  });

  it("finds an old poster by its layout and route, ignoring layout case", async () => {
    await db.collection("posters").doc("old1").set({
      posterType: "PosterGeoLogo",
      routeID: "tflVictoria",
      slug: "poster-geo-logo-tfl-victoria",
    });
    expect(await findLegacyPosterId("posterGeoLogo", "tflVictoria")).toBe(
      "old1",
    );
    expect(await findLegacyPosterId("posterGeoLogo", "nycF")).toBeNull();
  });
});
