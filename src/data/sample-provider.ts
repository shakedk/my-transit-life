// The sample provider: the networks bundled in public/samples/ (today BVG only, in three files),
// read as static files. It needs no key and no network beyond our own origin, so the app and
// every test work with it alone. The files are already normalised at build time
// (src/server/samples/convert.ts): routes in display order, longest line first, stops sorted.
//
// For the place picker it also knows the samples' cities (SAMPLE_PLACES, a tiny built-in list)
// and answers the sample networks whose routes reach into a map area, as local systems.

import { z } from 'zod';
import { areaBboxSchema, type AreaSystem, type Bbox, type Place } from '@/domain/area';
import { multiLineStringSchema } from '@/domain/geo';
import { networkIdSchema, routeIdSchema } from '@/domain/ids';
import {
  MODE_ORDER,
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

/**
 * The cities of the bundled samples, for place search without Geoapify (no key, or tests).
 * Berlin's box is the city state's boundary (OpenStreetMap, rounded to 0.01°).
 */
export const SAMPLE_PLACES: readonly Place[] = [
  {
    name: 'Berlin',
    detail: 'City · Germany',
    kind: 'city',
    center: [13.405, 52.52],
    bbox: [13.08, 52.33, 13.77, 52.68],
  },
];

export interface SampleProvider extends NetworkProvider {
  readonly source: 'sample';
  getNetwork(networkId: string, options?: CallOptions): Promise<NetworkSummary>;
  /** SAMPLE_PLACES whose name starts with `text` (case and accents ignored); [] under 2 letters. */
  searchPlaces(text: string, options?: CallOptions): Promise<Place[]>;
  /**
   * The sample networks with a route in the map area `bbox`, as local systems with the modes
   * they have. Loads each network's files (once). Throws NetworkError('invalid-input') for a
   * bad area, like the live provider.
   */
  listAreaSystems(bbox: Bbox, options?: CallOptions): Promise<AreaSystem[]>;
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

  /** A network's extent (around all its route shapes) and its modes in display order. */
  const extents = new Map<string, Promise<{ box: Bbox | null; modes: AreaSystem['modes'] }>>();
  function extentOf(networkId: string) {
    let extent = extents.get(networkId);
    if (!extent) {
      extent = loadNetwork(networkId).then((routes) => {
        let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
        const modes = new Set<string>();
        for (const { route, geometry } of routes.values()) {
          modes.add(route.mode);
          for (const line of geometry.coordinates) {
            for (const [lon, lat] of line) {
              west = Math.min(west, lon);
              east = Math.max(east, lon);
              south = Math.min(south, lat);
              north = Math.max(north, lat);
            }
          }
        }
        const box: Bbox | null = west <= east ? [west, south, east, north] : null;
        return { box, modes: MODE_ORDER.filter((mode) => modes.has(mode)) };
      });
      extent.catch(() => extents.delete(networkId));
      extents.set(networkId, extent);
    }
    return extent;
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

    // Sample networks are one city each: the area changes nothing.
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

    searchPlaces(text, options) {
      const query = fold(text.replaceAll(/\s+/gu, ' ').trim());
      const found =
        query.length < 2 ? [] : SAMPLE_PLACES.filter((place) => fold(place.name).startsWith(query));
      return abortable(Promise.resolve(found), options?.signal);
    },

    listAreaSystems(bbox, options) {
      const checked = areaBboxSchema.safeParse(bbox);
      if (!checked.success) {
        const message = checked.error.issues[0]?.message ?? 'Not a valid map area.';
        return Promise.reject(new NetworkError('invalid-input', message));
      }
      const [west, south, east, north] = checked.data;
      const work = loadIndex().then(async ({ networks: all }) => {
        const systems = await Promise.all(
          all.map(async ({ network }): Promise<AreaSystem | null> => {
            const { box, modes } = await extentOf(network.id);
            const overlaps =
              box !== null && box[0] < east && box[2] > west && box[1] < north && box[3] > south;
            if (!overlaps || modes.length === 0) return null;
            return {
              source: 'sample',
              id: network.id,
              name: network.name,
              shortName: network.shortName,
              modes,
              scope: 'local',
              place: network.place,
            };
          }),
        );
        return systems.filter((system) => system !== null);
      });
      return abortable(work, options?.signal);
    },
  };
}
