import { describe, expect, it, vi } from 'vitest';
import { NetworkError } from '@/domain/network';
import {
  createSampleProvider,
  isSampleNetworkId,
  SAMPLE_PLACES,
  type SampleLoader,
} from './sample-provider';
import { BVG_SAMPLE, diskSampleProvider, loadSampleFromDisk } from './test-samples';

async function failure(promise: Promise<unknown>): Promise<NetworkError> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof NetworkError))
    throw new Error(`Expected a NetworkError: ${String(error)}`);
  return error;
}

describe('sample provider', () => {
  it('lists the network for an empty search, and matches names, places and short names', async () => {
    const provider = diskSampleProvider();
    expect((await provider.listNetworks('')).map((n) => n.id)).toEqual([BVG_SAMPLE]);
    expect((await provider.listNetworks(' bvg ')).map((n) => n.id)).toEqual([BVG_SAMPLE]);
    expect((await provider.listNetworks('VERKEHRSBETRIEBE')).map((n) => n.id)).toEqual([
      BVG_SAMPLE,
    ]);
    expect((await provider.listNetworks('Berlín')).map((n) => n.id)).toEqual([BVG_SAMPLE]);
    expect(await provider.listNetworks('nowhere')).toEqual([]);
  });

  it('marks its networks as samples, with their credits', async () => {
    const network = await diskSampleProvider().getNetwork(BVG_SAMPLE);
    expect(network.source).toBe('sample');
    expect(network.attribution).toContain('DELFI');
    expect(isSampleNetworkId(BVG_SAMPLE)).toBe(true);
    expect(isSampleNetworkId('o-u33d-berlinerverkehrsbetriebe')).toBe(false);
  });

  it("merges BVG's three files into 24 routes in display order", async () => {
    const routes = await diskSampleProvider().listRoutes(BVG_SAMPLE);
    expect(routes).toHaveLength(24);
    expect(routes.slice(0, 3).map((r) => r.shortName)).toEqual(['U1', 'U2', 'U3']);
    expect([...new Set(routes.map((r) => r.mode))]).toEqual(['subway', 'tram', 'bus']);
  });

  it('gives a route geometry and stops by its key', async () => {
    const provider = diskSampleProvider();
    const geometry = await provider.getRouteGeometry('r-u33d-m10');
    expect(geometry.routeId).toBe('r-u33d-m10');
    expect((await provider.listStops('r-u33d-u1'))[0]?.name).toBe('U Uhlandstr. (Berlin)');
  });

  it('refuses bad ids and answers not-found for unknown ones', async () => {
    const provider = diskSampleProvider();
    expect((await failure(provider.listRoutes('not an id'))).code).toBe('invalid-input');
    expect((await failure(provider.listRoutes('o-u33d-nope~sample'))).code).toBe('not-found');
    expect((await failure(provider.getRouteGeometry('../x'))).code).toBe('invalid-input');
    expect((await failure(provider.listStops('r-u33d-nope'))).code).toBe('not-found');
    expect((await failure(provider.getNetwork(''))).code).toBe('invalid-input');
  });

  it('loads each file once, and tries again after a failure', async () => {
    let fail = true;
    const load = vi.fn<SampleLoader>((file) => {
      if (fail && file === 'index.json') return Promise.reject(new Error('offline'));
      return loadSampleFromDisk(file);
    });
    const provider = createSampleProvider(load);
    const error = await failure(provider.listNetworks(''));
    expect(error.code).toBe('upstream');
    fail = false;
    await provider.listRoutes(BVG_SAMPLE);
    await provider.listRoutes(BVG_SAMPLE);
    await provider.listStops('r-u33d-u1');
    expect(load.mock.calls.map(([file]) => file)).toEqual([
      'index.json',
      'index.json',
      'berlin-ubahn.json',
      'berlin-tram.json',
      'berlin-bus.json',
    ]);
  });

  it('refuses malformed files', async () => {
    const junk = createSampleProvider(() => Promise.resolve({ format: 'nope' }));
    expect((await failure(junk.listNetworks(''))).code).toBe('upstream');
    const wrongNetwork = createSampleProvider(async (file) => {
      const json = await loadSampleFromDisk(file);
      return file === 'index.json' ? json : Object.assign({}, json, { networkId: 'o-u33d-other' });
    });
    expect((await failure(wrongNetwork.listRoutes(BVG_SAMPLE))).code).toBe('upstream');
  });

  it('stops waiting when the call is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const call = diskSampleProvider().listRoutes(BVG_SAMPLE, { signal: controller.signal });
    await expect(call).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('sample provider: the place picker', () => {
  it("finds the samples' cities by the start of their name, case and accents ignored", async () => {
    const provider = diskSampleProvider();
    expect(await provider.searchPlaces('ber')).toEqual([SAMPLE_PLACES[0]]);
    expect(await provider.searchPlaces(' BÉRLIN ')).toEqual([SAMPLE_PLACES[0]]);
    expect(await provider.searchPlaces('b')).toEqual([]);
    expect(await provider.searchPlaces('erlin')).toEqual([]);
    // The sample city's box contains the sample network's routes.
    const [west, south, east, north] = SAMPLE_PLACES[0]!.bbox!;
    const [system] = await provider.listAreaSystems([west, south, west + 1, south + 0.5]);
    expect(system?.id).toBe(BVG_SAMPLE);
    expect(east - west).toBeLessThan(1);
    expect(north - south).toBeLessThan(1);
  });

  it('lists the sample network as a local system when its routes reach the area', async () => {
    const systems = await diskSampleProvider().listAreaSystems([13.35, 52.49, 13.45, 52.54]);
    expect(systems).toEqual([
      {
        source: 'sample',
        id: BVG_SAMPLE,
        name: 'Berliner Verkehrsbetriebe',
        shortName: 'BVG',
        modes: ['subway', 'tram', 'bus'],
        scope: 'local',
        place: 'Berlin, Germany',
      },
    ]);
  });

  it('lists nothing elsewhere, and refuses a bad area', async () => {
    const provider = diskSampleProvider();
    expect(await provider.listAreaSystems([-74.05, 40.7, -73.95, 40.8])).toEqual([]);
    const error = await failure(provider.listAreaSystems([13, 52, 15, 53]));
    expect(error.code).toBe('invalid-input');
    expect(error.message).toContain('too big');
  });
});
