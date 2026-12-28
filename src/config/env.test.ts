import { describe, expect, it } from "vitest";
import { assertEnv, findEnvProblems } from "./env";

const PUBLIC = {
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.x",
  NEXT_PUBLIC_FIREBASE_API_KEY: "k",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "d",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "p",
  NEXT_PUBLIC_FIREBASE_APP_ID: "a",
};

describe("findEnvProblems", () => {
  it("accepts the public values with no service account (ADC)", () => {
    expect(findEnvProblems(PUBLIC)).toEqual([]);
  });

  it("accepts a full service account", () => {
    expect(
      findEnvProblems({
        ...PUBLIC,
        SERVICE_ACCOUNT_PROJECT_ID: "p",
        SERVICE_ACCOUNT_CLIENT_EMAIL: "e",
        SERVICE_ACCOUNT_PRIVATE_KEY: "k",
      }),
    ).toEqual([]);
  });

  it("names each missing or empty public value", () => {
    const problems = findEnvProblems({
      ...PUBLIC,
      NEXT_PUBLIC_MAPBOX_TOKEN: "",
      NEXT_PUBLIC_FIREBASE_APP_ID: undefined,
    });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^NEXT_PUBLIC_MAPBOX_TOKEN is empty/);
    expect(problems[1]).toMatch(/^NEXT_PUBLIC_FIREBASE_APP_ID is missing/);
  });

  it("refuses a partial service account", () => {
    const problems = findEnvProblems({
      ...PUBLIC,
      SERVICE_ACCOUNT_PROJECT_ID: "p",
    });
    expect(problems).toEqual([
      expect.stringMatching(/set all of SERVICE_ACCOUNT_PROJECT_ID/),
    ]);
  });
});

describe("assertEnv", () => {
  it("throws one error that lists every problem", () => {
    expect(() => assertEnv({})).toThrow(/incomplete[\s\S]*MAPBOX[\s\S]*APP_ID/);
    expect(() => assertEnv(PUBLIC)).not.toThrow();
  });
});
