import { describe, expect, it } from "vitest";
import { PosterPatchSchema, readPosterDoc } from "./model";

describe("readPosterDoc", () => {
  it("reads the old shape: posterType, routeID, element_ keys, nested patterns", () => {
    const poster = readPosterDoc("p1", {
      posterType: "PosterGeoLogo",
      routeID: "tflVictoria",
      slug: "poster-geo-logo-tfl-victoria",
      posterID: "p1",
      element_logo: { x: 1, y: 2 },
      patterns: { a: { toDisplay: { toDisplay: false } } },
      stops: { s1: { toDisplay: true, label_lat: 5, junk: "x" } },
      "940GZZLUGGN": { toDisplay: true },
      merge: true,
    });
    expect(poster).toEqual({
      id: "p1",
      ownerId: undefined,
      layout: "PosterGeoLogo",
      routeId: "tflVictoria",
      stops: { s1: { toDisplay: true, label_lat: 5 } },
      patterns: { a: { toDisplay: false } },
      elements: { logo: { x: 1, y: 2 } },
      created: undefined,
      updated: undefined,
    });
  });

  it("prefers the new elements map over old element_ keys", () => {
    const poster = readPosterDoc("p1", {
      element_logo: { x: 1, y: 1 },
      elements: { logo: { x: 9, y: 9 }, title: { x: 3, y: 4 } },
    });
    expect(poster.elements).toEqual({
      logo: { x: 9, y: 9 },
      title: { x: 3, y: 4 },
    });
  });

  it("survives a document with no usable data", () => {
    expect(readPosterDoc("p1", undefined)).toMatchObject({
      id: "p1",
      stops: {},
      patterns: {},
      elements: {},
    });
  });
});

describe("PosterPatchSchema", () => {
  it("accepts stop, pattern and element updates", () => {
    const patch = {
      stops: { s1: { label_lat: 1, stopModifiedName: "A" } },
      patterns: { p: { toDisplay: true } },
      elements: { logo: { x: 1, y: 2 } },
    };
    expect(PosterPatchSchema.parse(patch)).toEqual(patch);
  });

  it("rejects any other field and wrong value types", () => {
    expect(PosterPatchSchema.safeParse({ ownerId: "u2" }).success).toBe(false);
    expect(PosterPatchSchema.safeParse({ posterID: "x" }).success).toBe(false);
    expect(
      PosterPatchSchema.safeParse({ stops: { s1: { label_lat: "1" } } })
        .success,
    ).toBe(false);
    expect(
      PosterPatchSchema.safeParse({ elements: { logo: { x: 1 } } }).success,
    ).toBe(false);
  });
});
