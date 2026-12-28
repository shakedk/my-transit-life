import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { isSafeId, listRouteIDs, loadDesignConfig, loadRouteData } =
  await import("./loadPosterData");

describe("isSafeId", () => {
  it("accepts route IDs with letters, digits, dash and underscore", () => {
    expect(isSafeId("berlin100-AlexanderPlatz")).toBe(true);
  });

  it("rejects path traversal and other characters", () => {
    expect(isSafeId("../../etc/passwd")).toBe(false);
    expect(isSafeId("a/b")).toBe(false);
    expect(isSafeId("")).toBe(false);
  });
});

describe("loadRouteData", () => {
  it("loads a route's data", async () => {
    const data = await loadRouteData("tflVictoria");
    expect(data).toHaveProperty("stops");
  });

  it("loads the base route for a variation", async () => {
    expect(await loadRouteData("berlin100-AlexanderPlatz")).toEqual(
      await loadRouteData("berlin100"),
    );
  });

  it("returns null for a missing route or an unsafe ID", async () => {
    expect(await loadRouteData("noSuchRoute")).toBeNull();
    expect(await loadRouteData("../package")).toBeNull();
  });
});

describe("loadDesignConfig", () => {
  it("loads a layout's config for a route", async () => {
    const config = await loadDesignConfig("posterGeoLogo", "tflVictoria");
    expect(config).not.toBeNull();
  });

  it("returns null when the route has no config for the layout", async () => {
    expect(await loadDesignConfig("posterGeoLogo", "berlin100")).toBeNull();
  });
});

describe("listRouteIDs", () => {
  it("lists the routes in public/data", async () => {
    const ids = await listRouteIDs();
    expect(ids).toContain("tflVictoria");
    expect(ids.every((id) => !id.endsWith(".json"))).toBe(true);
  });
});
