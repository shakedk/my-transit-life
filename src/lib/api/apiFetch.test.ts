import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "./apiFetch";

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);

afterEach(() => {
  fetchMock.mockReset();
});

describe("apiFetch", () => {
  it("returns the parsed JSON body", async () => {
    fetchMock.mockResolvedValue(new Response('{"posterID":"abc"}'));
    await expect(apiFetch("/api/x")).resolves.toEqual({ posterID: "abc" });
  });

  it("returns undefined for an empty body", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await expect(apiFetch("/api/x")).resolves.toBeUndefined();
  });

  it("throws ApiError with the status for a non-2xx response", async () => {
    fetchMock.mockResolvedValue(new Response("no", { status: 404 }));
    const error = await apiFetch("/api/missing").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, path: "/api/missing" });
  });

  it("sends a JSON body with the JSON content type", async () => {
    fetchMock.mockResolvedValue(new Response(null));
    await apiFetch("/api/x", { method: "PUT", json: { a: 1 } });
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toEqual({ "Content-Type": "application/json" });
  });

  it("passes the abort signal to fetch", async () => {
    fetchMock.mockResolvedValue(new Response(null));
    const controller = new AbortController();
    await apiFetch("/api/x", { signal: controller.signal });
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
  });
});
