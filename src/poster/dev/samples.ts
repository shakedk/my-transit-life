// Sample posters for the dev preview (/dev/poster) and the map's browser tests. They are built
// from the bundled sample networks (scratchpad ref/samples, see the licenses below), converted to
// poster documents: two longest parts per route, same-name stops within 400 m merged into one
// stop with all its routes. Every file goes through parsePoster, like any outside document.
//
// Data credits (also in each poster's network.attribution, printed on the poster):
//   Berlin (BVG): DELFI e.V. (www.delfi.de) via www.opendata-oepnv.de, CC BY 4.0; shapes derived
//   from OpenStreetMap (ODbL); U-Bahn colors from the VBB feed (CC BY 4.0).
//   London Underground: UK Department for Transport Bus Open Data Service (BODS), via Transitland.

import { parsePoster, type Poster } from '@/domain/poster';
import berlinBus from './fixtures/sample-berlin-bus.json';
import berlinTram from './fixtures/sample-berlin-tram.json';
import berlinUbahn from './fixtures/sample-berlin-ubahn.json';
import londonUnderground from './fixtures/sample-london-underground.json';

export const SAMPLE_IDS = [
  'berlin-ubahn',
  'berlin-tram',
  'berlin-bus',
  'london-underground',
] as const;
export type SampleId = (typeof SAMPLE_IDS)[number];

const RAW: Readonly<Record<SampleId, unknown>> = {
  'berlin-ubahn': berlinUbahn,
  'berlin-tram': berlinTram,
  'berlin-bus': berlinBus,
  'london-underground': londonUnderground,
};

/** A sample network as a poster (A3 portrait, classic, plain background). */
export function samplePoster(id: SampleId): Poster {
  const parsed = parsePoster(RAW[id]);
  if (!parsed.ok) throw new Error(`Sample ${id} is not a valid poster: ${parsed.error}`);
  return parsed.value;
}

/** Keeps only some routes, and the stops they serve. */
export function withRoutes(poster: Poster, routeIds: readonly string[]): Poster {
  const keep = new Set(routeIds);
  return {
    ...poster,
    routes: poster.routes.filter((r) => keep.has(r.id)),
    stops: poster.stops
      .filter((s) => s.routeIds.some((id) => keep.has(id)))
      .map((s) => ({
        id: s.id,
        name: s.name,
        position: s.position,
        routeIds: s.routeIds.filter((id) => keep.has(id)),
        dot: s.dot,
        label: s.label,
        visible: s.visible !== false,
      })),
  };
}
