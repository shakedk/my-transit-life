import { describe, expect, it } from "vitest";
import { findPosterLayout } from "./names";

describe("findPosterLayout", () => {
  it("ignores case, so the old capitalized links work", () => {
    expect(findPosterLayout("PosterGeoLogo")).toBe("posterGeoLogo");
    expect(findPosterLayout("posterGeoLogoA0")).toBe("posterGeoLogoA0");
  });

  it("returns undefined for an unknown layout", () => {
    expect(findPosterLayout("posterNope")).toBeUndefined();
  });
});
