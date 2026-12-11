// The sample provider: the networks bundled in public/samples/ (today BVG only, in three files),
// read as static files. It needs no key and no network beyond our own origin, so the app and
// every test work with it alone. The files are already normalised at build time
// (src/server/samples/convert.ts): routes in display order, longest line first, stops sorted.

import { z } from 'zod';
import { multiLineStringSchema } from '@/domain/geo';
import { networkIdSchema, routeIdSchema } from '@/domain/ids';
import {
  NetworkError,
  networkSummarySchema,
  routeSummarySchema,
  stopSummarySchema,
  type CallOptions,
  type NetworkProvider,
  type NetworkSummary,
  type RouteGeometry,
  type RouteSummary,
  type StopSummary,
} from '@/domain/network';

/** Where the files are served (public/samples/). */
export const SAMPLES_PATH = '/samples/';

/** Sample network ids end with this, so they never clash with the same operator's live id. */
export const SAMPLE_ID_SUFFIX = '~sample';

const fileName = z.string().regex(/^[a-z0-9-]+\.json$/u);

export const sampleIndexSchema = z.object({
  format: z.literal('transit-life-samples'),
  version: z.literal(1),
  networks: z
    .array(z.object({ network: networkSummarySchema, files: z.array(fileName).min(1).max(10) }))
    .max(20),
});

export const sampleFileSchema = z.object({
  format: z.literal('transit-life-sample'),
  version: z.literal(1),
  networkId: networkIdSchema,
  title: z.string().max(200),
  routes: z
    .array(
      z.object({
        route: routeSummarySchema,
        geometry: multiLineStringSchema,
        stops: z.array(stopSummarySchema).max(2000),
      }),
    )
    .max(200),
});
type SampleRoute = z.infer<typeof sampleFileSchema>['routes'][number];

/** Reads one file from public/samples/ and returns its JSON (unchecked). */
export type SampleLoader = (file: string) => Promise<unknown>;

export interface SampleProvider extends NetworkProvider {
  readonly source: 'sample';
  getNetwork(networkId: string, options?: CallOptions): Promise<NetworkSummary>;
}

/** Fetches files from our own origin. */
export function fetchSampleFile(file: string): Promise<unknown> {
  return fetch(`${SAMPLES_PATH}${file}`).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json() as Promise<unknown>;
  });
}

/** True for a sample network id. */
export function isSampleNetworkId(networkId: string): boolean {
  return networkId.endsWith(SAMPLE_ID_SUFFIX);
}

/** Folds case and accents: "Zürich" and "zurich" match. */
function fold(text: string): string {
  return text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();
}

function unreadable(): NetworkError {
  return new NetworkError('upstream', 'The sample data could not be read. Reload the page.');
}

/** Rejects when `signal` is aborted, without stopping the shared work behind `promise`. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export function createSampleProvider(load: SampleLoader = fetchSampleFile): SampleProvider {
  // Loaded once and shared; a failed load is forgotten so the next call tries again.
  let index: Promise<z.infer<typeof sampleIndexSchema>> | undefined;
  const networks = new Map<string, Promise<Map<string, SampleRoute>>>();

  function loadIndex() {
    index ??= load('index.json').then(
      (json) => {
        const parsed = sampleIndexSchema.safeParse(json);
        if (!parsed.success) throw unreadable();
        return parsed.data;
      },
      () => {
        throw unreadable();
      },
    );
    index.catch(() => {
      index = undefined;
    });
    return index;
  }

  async function entry(networkId: string) {
    if (!networkIdSchema.safeParse(networkId).success) {
      throw new NetworkError('invalid-input', 'Not a valid network id.');
    }
    const found = (await loadIndex()).networks.find((n) => n.network.id === networkId);
    if (!found) throw new NetworkError('not-found', 'There is no such sample network.');
    return found;
  }

  /** A network's routes by id, in display order (Map keeps insertion order). */
  function loadNetwork(networkId: string): Promise<Map<string, SampleRoute>> {
    let routes = networks.get(networkId);
    if (!routes) {
      routes = entry(networkId).then(async ({ files }) => {
        const contents = await Promise.all(files.map((file) => load(file).catch(() => null)));
        const byId = new Map<string, SampleRoute>();
        for (const json of contents) {
          const parsed = sampleFileSchema.safeParse(json);
          if (!parsed.success || parsed.data.networkId !== networkId) throw unreadable();
          for (const route of parsed.data.routes) byId.set(route.route.id, route);
        }
        return byId;
      });
      routes.catch(() => networks.delete(networkId));
      networks.set(networkId, routes);
    }
    return routes;
  }

  /** The sample route with this key, from whichever network has it. */
  async function findRoute(routeId: string): Promise<SampleRoute> {
    if (!routeIdSchema.safeParse(routeId).success) {
      throw new NetworkError('invalid-input', 'Not a valid route id.');
    }
    for (const { network } of (await loadIndex()).networks) {
      // Few, small networks: looking through them one by one is fine.
      // oxlint-disable-next-line no-await-in-loop
      const route = (await loadNetwork(network.id)).get(routeId);
      if (route) return route;
    }
    throw new NetworkError('not-found', 'There is no such sample route.');
  }

  return {
    source: 'sample',

    listNetworks(search, options) {
      const query = fold(search.trim());
      return abortable(
        loadIndex().then(({ networks: all }) =>
          all
            .map((n) => n.network)
            .filter((n) =>
              [n.name, n.shortName ?? '', n.place ?? '', n.id].some((text) =>
                fold(text).includes(query),
              ),
            ),
        ),
        options?.signal,
      );
    },

    getNetwork(networkId, options) {
      return abortable(
        entry(networkId).then((e) => e.network),
        options?.signal,
      );
    },

    listRoutes(networkId, options): Promise<RouteSummary[]> {
      return abortable(
        loadNetwork(networkId).then((routes) => [...routes.values()].map((r) => r.route)),
        options?.signal,
      );
    },

    getRouteGeometry(routeId, options): Promise<RouteGeometry> {
      return abortable(
        findRoute(routeId).then((r) => ({ routeId, geometry: r.geometry })),
        options?.signal,
      );
    },

    listStops(routeId, options): Promise<StopSummary[]> {
      return abortable(
        findRoute(routeId).then((r) => r.stops),
        options?.signal,
      );
    },
  };
}
