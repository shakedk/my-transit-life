import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../../lib/api/queryClient";
import { mergePosterPatch, posterKeys, usePoster, useSavePoster } from "./api";

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);
vi.spyOn(console, "error").mockImplementation(() => {});

afterEach(() => {
  fetchMock.mockReset();
});

function setup() {
  const queryClient = makeQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, wrapper };
}

/** A promise we resolve by hand, to control when a request finishes. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("usePoster", () => {
  it("aborts the request when the component unmounts", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const { wrapper } = setup();
    const { unmount } = renderHook(() => usePoster("p1"), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const signal = fetchMock.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    unmount();
    await waitFor(() => expect(signal?.aborted).toBe(true));
  });
});

describe("useSavePoster", () => {
  it("runs saves for one poster in call order, one at a time", async () => {
    const first = deferred<Response>();
    fetchMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(new Response(null));
    const { wrapper } = setup();
    const { result } = renderHook(() => useSavePoster("p1"), { wrapper });

    act(() => {
      result.current.mutate({ elements: { logo: { x: 1, y: 1 } } });
      result.current.mutate({ elements: { logo: { x: 2, y: 2 } } });
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // The second save waits for the first one.
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    first.resolve(new Response(null));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({ elements: { logo: { x: 2, y: 2 } } }),
    );
  });

  it("merges the save into the cached poster", async () => {
    fetchMock.mockResolvedValue(new Response(null));
    const { queryClient, wrapper } = setup();
    queryClient.setQueryData(posterKeys.doc("p1"), {
      stops: { s1: { label_lat: 1, toDisplay: true } },
    });
    const { result } = renderHook(() => useSavePoster("p1"), { wrapper });
    act(() => {
      result.current.mutate({ stops: { s1: { label_lat: 5 } } });
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(queryClient.getQueryData(posterKeys.doc("p1"))).toEqual({
      stops: { s1: { label_lat: 5, toDisplay: true } },
    });
  });
});

describe("mergePosterPatch", () => {
  it("replaces arrays and plain values, and merges nested maps", () => {
    expect(
      mergePosterPatch(
        { a: { b: 1, c: 2 }, d: [1, 2] },
        { a: { b: 3 }, d: [9] },
      ),
    ).toEqual({ a: { b: 3, c: 2 }, d: [9] });
  });
});
