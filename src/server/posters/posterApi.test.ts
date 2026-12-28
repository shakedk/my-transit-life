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

const { POST } = await import("../../../app/api/poster/route");
const { GET, PUT, DELETE } = await import("../../../app/api/poster/[id]/route");

const json = (body: unknown, init: RequestInit = {}) =>
  new Request("http://test/api/poster", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  db = createFakeFirestore();
  currentUser = { uid: "u1" };
});

describe("POST /api/poster", () => {
  it("creates a poster with only the allowed fields, then finds it again", async () => {
    const body = {
      posterType: "posterGeoLogo",
      routeID: "tflVictoria",
      evil: 1,
    };
    const first = await POST(json(body));
    expect(first.status).toBe(201);
    const { id } = await first.json();

    const second = await POST(json(body));
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ id });

    const stored = db.dump("posters")[id];
    expect(stored).toMatchObject({
      posterType: "posterGeoLogo",
      routeID: "tflVictoria",
      slug: "poster-geo-logo-tfl-victoria",
    });
    expect(stored).not.toHaveProperty("evil");
    expect(stored).toHaveProperty("ownerId", "u1");
  });

  it("finds an existing poster without sign-in, but creating one needs it", async () => {
    const body = { posterType: "posterGeoLogo", routeID: "r9" };
    const { id } = await (await POST(json(body))).json();
    currentUser = null;
    const found = await POST(json(body));
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({ id });
    const create = await POST(
      json({ posterType: "posterGeoLogo", routeID: "new1" }),
    );
    expect(create.status).toBe(401);
  });

  it("refuses a write from another site", async () => {
    const res = await POST(
      json(
        { posterType: "posterGeoLogo", routeID: "r1" },
        { headers: { origin: "https://evil.example", host: "test" } },
      ),
    );
    expect(res.status).toBe(403);
  });

  it("finds the poster whatever the layout's capitalization", async () => {
    const a = await (
      await POST(json({ posterType: "posterGeoLogo", routeID: "x1" }))
    ).json();
    const b = await (
      await POST(json({ posterType: "PosterGeoLogo", routeID: "x1" }))
    ).json();
    expect(b.id).toBe(a.id);
  });

  it("rejects an unknown layout, an unsafe route ID, and bad JSON", async () => {
    expect(
      (await POST(json({ posterType: "nope", routeID: "x" }))).status,
    ).toBe(400);
    expect(
      (await POST(json({ posterType: "posterGeoLogo", routeID: "../x" })))
        .status,
    ).toBe(400);
    expect((await POST(json("{not json"))).status).toBe(400);
  });

  it("refuses a body over the size limit", async () => {
    const big = JSON.stringify({
      posterType: "posterGeoLogo",
      routeID: "x",
      pad: "a".repeat(300_000),
    });
    expect((await POST(json(big))).status).toBe(413);
  });
});

describe("/api/poster/[id]", () => {
  async function createPoster() {
    const res = await POST(
      json({ posterType: "posterGeoLogo", routeID: "r1" }),
    );
    return (await res.json()).id as string;
  }

  it("GET returns the poster, or 404 when it is missing or the ID is unsafe", async () => {
    const id = await createPoster();
    const res = await GET(new Request("http://test"), ctx(id));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      routeId: "r1",
      layout: "posterGeoLogo",
      ownerId: "u1",
    });
    expect((await GET(new Request("http://test"), ctx("missing"))).status).toBe(
      404,
    );
    expect((await GET(new Request("http://test"), ctx("../x"))).status).toBe(
      404,
    );
  });

  it("PUT merges nested maps and answers once with 204", async () => {
    const id = await createPoster();
    const put = (body: unknown) =>
      PUT(
        new Request("http://test", {
          method: "PUT",
          body: JSON.stringify(body),
        }),
        ctx(id),
      );
    expect(
      (await put({ stops: { s1: { label_lat: 1, toDisplay: true } } })).status,
    ).toBe(204);
    expect((await put({ stops: { s1: { label_lat: 2 } } })).status).toBe(204);
    expect(db.dump("posters")[id]).toMatchObject({
      stops: { s1: { label_lat: 2, toDisplay: true } },
    });
  });

  it("PUT may not change the slug, and 404s for a missing poster", async () => {
    const id = await createPoster();
    const res = await PUT(
      new Request("http://test", { method: "PUT", body: '{"slug":"other"}' }),
      ctx(id),
    );
    expect(res.status).toBe(400);
    const missing = await PUT(
      new Request("http://test", { method: "PUT", body: "{}" }),
      ctx("missing"),
    );
    expect(missing.status).toBe(404);
  });

  it("PUT and DELETE need a signed-in user", async () => {
    const id = await createPoster();
    currentUser = null;
    const put = await PUT(
      new Request("http://test", { method: "PUT", body: "{}" }),
      ctx(id),
    );
    expect(put.status).toBe(401);
    expect((await DELETE(new Request("http://test"), ctx(id))).status).toBe(
      401,
    );
  });

  it("PUT and DELETE are for the owner only", async () => {
    const id = await createPoster();
    currentUser = { uid: "u2" };
    const put = await PUT(
      new Request("http://test", { method: "PUT", body: "{}" }),
      ctx(id),
    );
    expect(put.status).toBe(403);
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
    const put = await PUT(
      new Request("http://test", { method: "PUT", body: "{}" }),
      ctx("legacy"),
    );
    expect(put.status).toBe(403);
  });

  it("PUT accepts only stops, patterns and elements", async () => {
    const id = await createPoster();
    const put = (body: string) =>
      PUT(new Request("http://test", { method: "PUT", body }), ctx(id));
    expect((await put('{"elements":{"logo":{"x":1,"y":2}}}')).status).toBe(204);
    expect((await put('{"posterID":"x"}')).status).toBe(400);
    expect((await put('{"stops":{"s1":{"label_lat":"1"}}}')).status).toBe(400);
  });

  it("PUT may not change the owner", async () => {
    const id = await createPoster();
    const res = await PUT(
      new Request("http://test", { method: "PUT", body: '{"ownerId":"u2"}' }),
      ctx(id),
    );
    expect(res.status).toBe(400);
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
