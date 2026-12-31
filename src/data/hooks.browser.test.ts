// The data hooks in real Chromium: the samples are fetched from /samples/ (Vite serves public/),
// and a fake /api stands in for our server.
import { describe, expect, it } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { PLACES_ATTRIBUTION, type Bbox } from '@/domain/area';
import type { RouteSummary } from '@/domain/network';
import { createAppProvider, LIVE_OFF_NOTICE } from './app-provider';
import {
  useAreaSystems,
  useLiveStatus,
  useNetwork,
  useNetworks,
  usePlaces,
  useRoutes,
  useStops,
  type AsyncState,
} from './hooks';
import { createLiveProvider } from './live-provider';
import { createSampleProvider } from './sample-provider';

const BVG_SAMPLE = 'o-u33d-berlinerverkehrsbetriebe~sample';
const LIVE_A = 'o-u33d-livea';
const LIVE_B = 'o-u33d-liveb';

function liveRoute(networkId: string, id: string): RouteSummary {
  return {
    id,
    onestopId: null,
    networkId,
    shortName: id,
    longName: '',
    mode: 'bus',
    color: null,
    textColor: null,
  };
}

/** Records every /api request; `respond` answers it (or never, until aborted). */
function fakeApi(respond: (url: URL, signal: AbortSignal | undefined) => Promise<Response>) {
  const requests: { url: URL; signal: AbortSignal | undefined }[] = [];
  const fetchFake: typeof fetch = (input, init) => {
    const href = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    const url = new URL(href, location.origin);
    const signal = init?.signal ?? undefined;
    requests.push({ url, signal });
    return respond(url, signal);
  };
  const provider = createAppProvider(
    createLiveProvider({ fetch: fetchFake }),
    createSampleProvider(),
  );
  return { provider, requests };
}

/** Never answers; rejects when aborted. */
function hang(signal: AbortSignal | undefined): Promise<Response> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
}

const noKey = () =>
  fakeApi((url) =>
    Promise.resolve(
      url.pathname === '/api/status'
        ? Response.json({ live: false })
        : Response.json({ error: { code: 'unavailable', message: 'No key.' } }, { status: 503 }),
    ),
  );

function statusOf<T>(state: AsyncState<T>): string {
  return state.status;
}

describe('useNetworks', () => {
  it('lists the sample networks and says live data is off', async () => {
    const { provider } = noKey();
    const { result } = await renderHook(() => useNetworks('', { provider }));
    expect(result.current.status).toBe('loading');
    await expect.poll(() => statusOf(result.current)).toBe('success');
    const state = result.current;
    if (state.status !== 'success') throw new Error('not loaded');
    expect(state.data.map((n) => n.id)).toEqual([BVG_SAMPLE]);
    expect(state.notice).toBe(LIVE_OFF_NOTICE);
  });

  it('waits for typing to pause: one search for the last text', async () => {
    const { provider, requests } = fakeApi((url) =>
      Promise.resolve(
        url.pathname === '/api/status'
          ? Response.json({ live: true })
          : Response.json({ networks: [] }),
      ),
    );
    const { result, rerender } = await renderHook(
      (props?: { search: string }) => useNetworks(props?.search ?? '', { provider }),
      { initialProps: { search: 'b' } },
    );
    await rerender({ search: 'bv' });
    await rerender({ search: 'bvg' });
    await expect.poll(() => statusOf(result.current)).toBe('success');
    const searches = requests.filter((r) => r.url.pathname === '/api/networks');
    expect(searches.map((r) => r.url.searchParams.get('search'))).toEqual(['bvg']);
  });
});

describe('useRoutes and useStops', () => {
  it('are idle without an id, then load sample data', async () => {
    const { provider } = noKey();
    const none: { id: string | null } = { id: null };
    const { result, rerender } = await renderHook(
      (props?: { id: string | null }) => useRoutes(props?.id ?? null, { provider }),
      { initialProps: none },
    );
    expect(result.current).toEqual({ status: 'idle' });
    await rerender({ id: BVG_SAMPLE });
    await expect.poll(() => statusOf(result.current)).toBe('success');
    if (result.current.status !== 'success') throw new Error('not loaded');
    expect(result.current.data).toHaveLength(24);

    const stops = await renderHook(() => useStops('r-u33d-u1', { provider }));
    await expect.poll(() => statusOf(stops.result.current)).toBe('success');
  });

  it('cancel the old request when the id changes, and never show its answer', async () => {
    const { provider, requests } = fakeApi((url, signal) => {
      if (url.pathname === '/api/status') return Promise.resolve(Response.json({ live: true }));
      const network = url.searchParams.get('network');
      if (network === LIVE_A) return hang(signal);
      return Promise.resolve(Response.json({ routes: [liveRoute(LIVE_B, '2')] }));
    });
    const { result, rerender } = await renderHook(
      (props?: { id: string }) => useRoutes(props?.id ?? null, { provider }),
      { initialProps: { id: LIVE_A } },
    );
    await expect.poll(() => requests.length).toBe(1);
    await rerender({ id: LIVE_B });
    await expect.poll(() => statusOf(result.current)).toBe('success');
    if (result.current.status !== 'success') throw new Error('not loaded');
    expect(result.current.data.map((r) => r.networkId)).toEqual([LIVE_B]);
    expect(requests[0]?.signal?.aborted).toBe(true);
  });

  it('report errors with a message safe to show', async () => {
    const { provider } = noKey();
    const { result } = await renderHook(() => useStops('174089541', { provider }));
    await expect.poll(() => statusOf(result.current)).toBe('error');
    expect(result.current).toEqual({ status: 'error', error: 'No key.' });
  });

  it('load again when `retry` changes, after an error', async () => {
    let calls = 0;
    const { provider } = fakeApi(() => {
      calls += 1;
      return Promise.resolve(
        calls === 1
          ? Response.json({ error: { code: 'timeout', message: 'Too slow.' } }, { status: 504 })
          : Response.json({ routes: [liveRoute(LIVE_A, '7')] }),
      );
    });
    const { result, rerender } = await renderHook(
      (props?: { retry: number }) => useRoutes(LIVE_A, { provider, retry: props?.retry ?? 0 }),
      { initialProps: { retry: 0 } },
    );
    await expect.poll(() => statusOf(result.current)).toBe('error');
    await rerender({ retry: 1 });
    expect(result.current.status).toBe('loading');
    await expect.poll(() => statusOf(result.current)).toBe('success');
    expect(calls).toBe(2);
  });
});

describe('useNetwork and useLiveStatus', () => {
  it('load a sample network with its credit, and report live data as off', async () => {
    const { provider } = noKey();
    const network = await renderHook(() => useNetwork(BVG_SAMPLE, { provider }));
    await expect.poll(() => statusOf(network.result.current)).toBe('success');
    if (network.result.current.status !== 'success') throw new Error('not loaded');
    expect(network.result.current.data.attribution).toContain('DELFI');

    const live = await renderHook(() => useLiveStatus({ provider }));
    await expect.poll(() => live.result.current).toBe('unavailable');
  });
});

describe('usePlaces', () => {
  it('is idle under 2 characters, then searches once for the last text', async () => {
    const { provider, requests } = fakeApi(() =>
      Promise.resolve(Response.json({ places: [], attribution: PLACES_ATTRIBUTION })),
    );
    const { result, rerender } = await renderHook(
      (props?: { text: string }) => usePlaces(props?.text ?? '', { provider }),
      { initialProps: { text: 'k' } },
    );
    expect(result.current).toEqual({ status: 'idle' });
    await rerender({ text: 'kr' });
    await rerender({ text: 'kreuz' });
    await expect.poll(() => statusOf(result.current)).toBe('success');
    expect(result.current).toEqual({
      status: 'success',
      data: { places: [], attribution: PLACES_ATTRIBUTION },
    });
    expect(requests.map((r) => r.url.searchParams.get('text'))).toEqual(['kreuz']);
  });

  it("offers the samples' cities and says why when place search is off", async () => {
    const { provider } = noKey();
    const { result } = await renderHook(() => usePlaces('berlin', { provider }));
    await expect.poll(() => statusOf(result.current)).toBe('success');
    if (result.current.status !== 'success') throw new Error('not loaded');
    expect(result.current.data.places.map((p) => p.name)).toEqual(['Berlin']);
    expect(result.current.data.attribution).toBeNull();
    expect(result.current.notice).toBe('No key.');
  });
});

describe('useAreaSystems', () => {
  it('is idle without an area, then lists the sample network in Berlin', async () => {
    const { provider } = noKey();
    const none: { bbox: Bbox | null } = { bbox: null };
    const { result, rerender } = await renderHook(
      (props?: { bbox: Bbox | null }) => useAreaSystems(props?.bbox ?? null, { provider }),
      { initialProps: none },
    );
    expect(result.current).toEqual({ status: 'idle' });
    await rerender({ bbox: [13.35, 52.49, 13.45, 52.54] });
    await expect.poll(() => statusOf(result.current)).toBe('success');
    if (result.current.status !== 'success') throw new Error('not loaded');
    expect(result.current.data.map((s) => s.id)).toEqual([BVG_SAMPLE]);
    expect(result.current.notice).toBe(LIVE_OFF_NOTICE);
  });

  it('asks once while the map moves inside the same grid cells', async () => {
    const { provider, requests } = fakeApi((url) =>
      Promise.resolve(
        url.pathname === '/api/status'
          ? Response.json({ live: true })
          : Response.json({ systems: [] }),
      ),
    );
    const { result, rerender } = await renderHook(
      (props?: { bbox: Bbox }) =>
        useAreaSystems(props?.bbox ?? [13.351, 52.491, 13.449, 52.539], { provider }),
      { initialProps: { bbox: [13.351, 52.491, 13.449, 52.539] } },
    );
    await rerender({ bbox: [13.352, 52.492, 13.448, 52.538] });
    await expect.poll(() => statusOf(result.current)).toBe('success');
    await rerender({ bbox: [13.353, 52.493, 13.447, 52.537] });
    expect(result.current.status).toBe('success');
    const asked = requests.filter((r) => r.url.pathname === '/api/area');
    expect(asked.map((r) => r.url.searchParams.get('bbox'))).toEqual(['13.35,52.49,13.45,52.54']);
  });

  it('says to zoom in when the area is too big', async () => {
    const { provider } = noKey();
    const { result } = await renderHook(() => useAreaSystems([13, 52, 15, 53], { provider }));
    await expect.poll(() => statusOf(result.current)).toBe('error');
    expect(result.current).toEqual({
      status: 'error',
      error: 'The area is too big: zoom in to at most 1° each way',
    });
  });
});
