import { describe, expect, it } from "vitest";
import { readPatternSelection } from "./patterns";

describe("readPatternSelection", () => {
  it("keeps flat values", () => {
    expect(
      readPatternSelection({ a: { toDisplay: true }, b: { toDisplay: false } }),
    ).toEqual({ a: { toDisplay: true }, b: { toDisplay: false } });
  });

  it("unwraps the old nested shape, so a hidden pattern stays hidden", () => {
    expect(
      readPatternSelection({
        a: { toDisplay: { toDisplay: false } },
        b: { toDisplay: { toDisplay: true } },
      }),
    ).toEqual({ a: { toDisplay: false }, b: { toDisplay: true } });
  });

  it("returns an empty selection for missing data", () => {
    expect(readPatternSelection(undefined)).toEqual({});
  });
});
