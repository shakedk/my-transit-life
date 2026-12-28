import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirestore } from "../testing/emulators";

vi.mock("server-only", () => ({}));
const { getDb } = await import("../db");
const repo = await import("./repository");

beforeEach(clearFirestore);

const input = { layout: "posterGeoLogo", routeId: "tflVictoria" } as const;

describe("poster repository on the Firestore emulator", () => {
  it("creates, reads, and lists a user's posters", async () => {
    const id = await repo.createPoster(input, "u1");
    await repo.createPoster(input, "u2");
    expect(await repo.getPoster(id)).toMatchObject({ ...input, ownerId: "u1" });
    expect((await repo.listPostersOf("u1")).map((p) => p.id)).toEqual([id]);
  });

  it("merges nested maps on update, like the client cache does", async () => {
    const id = await repo.createPoster(input, "u1");
    await repo.updatePoster(
      id,
      { stops: { s1: { label_lat: 1, toDisplay: true } } },
      "u1",
    );
    await repo.updatePoster(
      id,
      { stops: { s1: { label_lat: 2 } }, elements: { logo: { x: 1, y: 2 } } },
      "u1",
    );
    expect(await repo.getPoster(id)).toMatchObject({
      stops: { s1: { label_lat: 2, toDisplay: true } },
      elements: { logo: { x: 1, y: 2 } },
    });
  });

  it("refuses changes from anyone but the owner, and to posters without one", async () => {
    const id = await repo.createPoster(input, "u1");
    await expect(repo.updatePoster(id, {}, "u2")).rejects.toMatchObject({
      status: 403,
    });
    await expect(repo.deletePoster(id, "u2")).rejects.toMatchObject({
      status: 403,
    });
    await getDb()
      .collection("posters")
      .doc("legacy")
      .set({ posterType: "posterGeoLogo", routeID: "r1" });
    await expect(repo.updatePoster("legacy", {}, "u1")).rejects.toMatchObject({
      status: 403,
    });
    await expect(repo.updatePoster("missing", {}, "u1")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("finds an old poster by its slug with an indexed query", async () => {
    await getDb().collection("posters").doc("old1").set({
      posterType: "PosterGeoLogo",
      routeID: "tflVictoria",
      slug: "poster-geo-logo-tfl-victoria",
    });
    expect(await repo.findLegacyPosterId("posterGeoLogo", "tflVictoria")).toBe(
      "old1",
    );
    expect(await repo.findLegacyPosterId("posterGeoLogo", "nycF")).toBeNull();
  });

  it("deletes a poster", async () => {
    const id = await repo.createPoster(input, "u1");
    await repo.deletePoster(id, "u1");
    expect(await repo.getPoster(id)).toBeNull();
  });
});
