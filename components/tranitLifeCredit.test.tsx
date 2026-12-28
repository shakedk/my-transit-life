import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import TransitLifeCredit from "./tranitLifeCredit";

describe("TransitLifeCredit", () => {
  it("shows the credit line", () => {
    render(<TransitLifeCredit />);
    expect(
      screen.getByText("Produced by www.transitlife.co"),
    ).toBeInTheDocument();
  });

  it("uses the given font", () => {
    render(<TransitLifeCredit font="Oswald" creditFontSize={20} />);
    expect(screen.getByText("Produced by www.transitlife.co")).toHaveStyle({
      fontFamily: "Oswald",
      fontSize: "20px",
    });
  });
});
