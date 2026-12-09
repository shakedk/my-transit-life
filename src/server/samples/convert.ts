// Builds the bundled sample networks (public/samples/) from the trimmed Transitland extracts the
// samples research made (scratchpad ref/samples/*.json, see public/samples/ATTRIBUTION.md).
// It runs the same normalisation as the live proxy (longest line first, stops sorted along it)
// once, at build time, so the browser only has to read the files. Pure: generate.test.ts does
// the file I/O when SAMPLES_SOURCE is set.

import { z } from 'zod';
import type { MultiLineString } from '@/domain/geo';
import type { NetworkSummary, RouteSummary, StopSummary } from '@/domain/network';
import { sanitizeLines, sortAlongLine, toLonLat, toMultiLineString } from '../geo';
import { cleanText, compareRoutes, routeMode, toHexColor } from '../transitland/normalize';

/** The extract format (made by the samples research's build.py from Transitland records). */
const extractSchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.record(z.string(), z.unknown()),
  license: z.object({
    feed_onestop_id: z.string(),
    feed_name: z.string(),
    license_url: z.string(),
    spdx: z.string().nullable(),
    attribution_text: z.string(),
  }),
  operator: z.object({
    onestop_id: z.string(),
    name: z.string(),
    short_name: z.string().nullable(),
    city: z.string(),
    country: z.string(),
  }),
  routes: z.array(
    z.object({
      onestop_id: z.string(),
      route_short_name: z.string().nullable(),
      route_long_name: z.string().nullable(),
      route_type: z.number().int(),
      route_color: z.string().nullable(),
      route_text_color: z.string().nullable(),
      geometry: z.unknown(),
      stops: z.array(
        z.object({
          onestop_id: z.string(),
          name: z.string(),
          station: z.string().nullable(),
          coordinates: z.array(z.number()),
        }),
      ),
    }),
  ),
});
export type SampleExtract = z.infer<typeof extractSchema>;

/** One route in a sample file: everything a poster needs, already normalised. */
export interface SampleRoute {
  route: RouteSummary;
  geometry: MultiLineString;
  stops: StopSummary[];
}

/** A sample file (public/samples/<name>.json). The client reads it with src/data's schema. */
export interface SampleFile {
  format: 'transit-life-sample';
  version: 1;
  networkId: string;
  title: string;
  /** Where the data came from (feed, version, fetch date) and its license. */
  source: Record<string, unknown>;
  routes: SampleRoute[];
}

/** The list of sample networks (public/samples/index.json). */
export interface SampleIndex {
  format: 'transit-life-samples';
  version: 1;
  networks: { network: NetworkSummary; files: string[] }[];
}

/** Checks an extract; throws with the first problem. */
export function parseExtract(input: unknown): SampleExtract {
  return extractSchema.parse(input);
}

/** One extract → a sample file whose routes belong to `networkId`. */
export function convertExtract(extract: SampleExtract, networkId: string): SampleFile {
  const routes = extract.routes.map((raw): SampleRoute => {
    const lines = sanitizeLines(raw.geometry);
    const geometry = toMultiLineString(lines);
    if (!geometry) throw new Error(`${raw.onestop_id} has no usable geometry`);
    const seen = new Set<string>();
    const stops: StopSummary[] = [];
    for (const stop of raw.stops) {
      const position = toLonLat(stop.coordinates);
      if (!position || seen.has(stop.onestop_id)) continue;
      seen.add(stop.onestop_id);
      stops.push({
        id: stop.onestop_id,
        onestopId: stop.onestop_id,
        name: cleanText(stop.name),
        station: cleanText(stop.station) || null,
        position,
      });
    }
    return {
      route: {
        // Sample keys are Onestop ids: unique within the samples (checked in samples.test.ts).
        id: raw.onestop_id,
        onestopId: raw.onestop_id,
        networkId,
        shortName: cleanText(raw.route_short_name),
        longName: cleanText(raw.route_long_name),
        mode: routeMode(raw.route_type),
        color: toHexColor(raw.route_color),
        textColor: toHexColor(raw.route_text_color),
      },
      geometry,
      stops: sortAlongLine(stops, lines[0]!, (stop) => stop.position),
    };
  });
  return {
    format: 'transit-life-sample',
    version: 1,
    networkId,
    title: extract.title,
    source: { ...extract.source, license: extract.license },
    // Display order (mode, then name), as the live proxy sends routes.
    routes: routes.toSorted((a, b) => compareRoutes(a.route, b.route)),
  };
}

/** How the extracts group into sample networks, and what each network credits. */
export interface SampleNetworkPlan {
  network: Omit<NetworkSummary, 'source'>;
  /** Extract file names (also the sample file names). */
  files: string[];
}

/** The sample index for `plans`. */
export function sampleIndex(plans: readonly SampleNetworkPlan[]): SampleIndex {
  return {
    format: 'transit-life-samples',
    version: 1,
    networks: plans.map((plan) => ({
      network: { ...plan.network, source: 'sample' },
      files: [...plan.files],
    })),
  };
}

const VBB_COLORS =
  'U-Bahn line colors: Verkehrsverbund Berlin-Brandenburg (VBB), unternehmen.vbb.de, CC BY 4.0.';

/**
 * What BODS data asks of anyone who shows it (public/samples/ATTRIBUTION.md): the Open Government
 * Licence statement, and what The Public Service Vehicles (Open Data) (England) Regulations
 * 2020, reg. 16(3), ask of apps: no accuracy guarantee, and the data file's date.
 */
function bodsTerms(extract: SampleExtract | undefined): string {
  const fetched = extract?.source['feed_version_fetched_at'];
  const date = typeof fetched === 'string' ? fetched.slice(0, 10) : '';
  return [
    'Contains public sector information licensed under the Open Government Licence v3.0.',
    'The Secretary of State cannot guarantee the accuracy or quality of this information.',
    ...(date ? [`Data as published on ${date}.`] : []),
  ].join(' ');
}

/**
 * The bundled networks. Sample network ids end in `~sample`, so they never clash with the same
 * operator's live id when both are listed (the client routes calls by id).
 */
export function samplePlans(extracts: ReadonlyMap<string, SampleExtract>): SampleNetworkPlan[] {
  const delfi = extracts.get('berlin-ubahn.json')?.license.attribution_text ?? '';
  const london = extracts.get('london-underground.json');
  const bods = london?.license.attribution_text ?? '';
  return [
    {
      network: {
        id: 'o-u33d-berlinerverkehrsbetriebe~sample',
        name: 'Berliner Verkehrsbetriebe',
        shortName: 'BVG',
        place: 'Berlin, Germany',
        attribution: `${delfi} ${VBB_COLORS}`,
      },
      files: ['berlin-ubahn.json', 'berlin-tram.json', 'berlin-bus.json'],
    },
    {
      network: {
        id: 'o-gcpv-londonundergroundtfl~sample',
        name: 'London Underground (TfL)',
        shortName: 'TfL',
        place: 'London, United Kingdom',
        attribution: `${bods} ${bodsTerms(london)}`,
      },
      files: ['london-underground.json'],
    },
  ];
}
