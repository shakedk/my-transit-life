import { describe, expect, it } from "vitest";
import { posterSlug } from "./utils";

describe("posterSlug", () => {
  it("dashes the layout and the route ID", () => {
    expect(posterSlug("posterGeoLogoA0", "tlv25")).toBe(
      "poster-geo-logo-a0-tlv25",
    );
  });

  it("matches the slugs stored in Firestore", () => {
    expect(posterSlug("posterGeoLogo", "tflVictoria")).toBe(
      "poster-geo-logo-tfl-victoria",
    );
  });
});
