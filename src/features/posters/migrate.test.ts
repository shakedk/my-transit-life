import { describe, expect, it } from "vitest";
import { planPosterMigration } from "./migrate";

describe("planPosterMigration", () => {
  it("moves an old poster to the current shape and gives it the owner", () => {
    const result = planPosterMigration(
      "p1",
      {
        posterType: "PosterGeoLogo",
        routeID: "tflVictoria",
        slug: "poster-geo-logo-tfl-victoria",
        posterID: "p1",
        created: "2023-01-01",
        updated: "2024-01-01",
        element_logo: { x: 1, y: 2 },
        patterns: { a: { toDisplay: { toDisplay: false } } },
        stops: { s1: { toDisplay: true, junk: 1 } },
        "940GZZLUGGN": { toDisplay: true },
      },
      "owner1",
    );
    expect(result).toEqual({
      action: "write",
      doc: {
        layout: "posterGeoLogo",
        routeId: "tflVictoria",
        ownerId: "owner1",
        stops: { s1: { toDisplay: true } },
        patterns: { a: { toDisplay: false } },
        elements: { logo: { x: 1, y: 2 } },
        slug: "poster-geo-logo-tfl-victoria",
        created: "2023-01-01",
        updated: "2024-01-01",
      },
      changes: [
        "set owner",
        "rename posterType/routeID",
        "move element_* to elements",
        "drop stray fields",
        "fix pattern values",
        "clean stops",
      ],
    });
  });

  it("keeps an existing owner", () => {
    const result = planPosterMigration(
      "p1",
      { layout: "posterGeoLogo", routeId: "r1", ownerId: "someone" },
      "owner1",
    );
    expect(result).toMatchObject({
      action: "write",
      doc: { ownerId: "someone" },
    });
  });

  it("makes no changes to a poster that is already current", () => {
    const result = planPosterMigration(
      "p1",
      {
        layout: "posterGeoLogo",
        routeId: "r1",
        ownerId: "u1",
        stops: {},
        patterns: {},
        elements: {},
      },
      "owner1",
    );
    expect(result).toMatchObject({ action: "write", changes: [] });
  });

  it("skips a poster whose layout this code doesn't have", () => {
    expect(
      planPosterMigration(
        "p1",
        { posterType: "PosterOct7", routeID: "beeri" },
        "o",
      ),
    ).toEqual({ action: "skip", reason: "unknown layout PosterOct7" });
  });

  it("skips a document without a layout or route", () => {
    expect(planPosterMigration("p1", { created: "x" }, "o")).toEqual({
      action: "skip",
      reason: "no layout or route",
    });
  });
});
