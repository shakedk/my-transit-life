// The parts of Transitland REST v2 responses we read, as lenient zod schemas. Everything from
// Transitland is untrusted: a field we need that is missing or of the wrong type drops that one
// record, never the whole response (see parseEach). Unknown fields are stripped.
// Verified against recorded responses (2026-12-08, fixtures/ beside this file).

import { z } from 'zod';

const text = z.string().nullish();

/** `meta` on list responses: `after` is the cursor for the next page; the last page has none. */
export const metaSchema = z.object({ after: z.number().int().nullish() }).nullish();

export const rawPlaceSchema = z.object({
  adm0_name: text,
  adm1_name: text,
  city_name: text,
});

/** Codes that are not a list of whole numbers count as missing (they drop no record). */
const routeTypes = z.array(z.number().int()).nullish().catch(null);

/** One agency of an operator: where it runs and what it runs (read by area.ts). */
export const rawAgencySchema = z.object({
  places: z.array(rawPlaceSchema).nullish(),
  /** Extended (100–1700) or basic GTFS route types its routes use. */
  route_types: routeTypes,
  /** The same, as basic GTFS route types (0–12). */
  route_types_basic: routeTypes,
  /** Its service area: a GeoJSON Polygon or MultiPolygon. Checked later by area.ts. */
  geometry: z.unknown().optional(),
});
export type RawAgency = z.infer<typeof rawAgencySchema>;

export const rawOperatorFeedSchema = z.object({
  id: z.number().int().nullish(),
  onestop_id: z.string(),
  name: text,
  /** GTFS, GTFS_RT, ... only GTFS feeds carry routes. */
  spec: text,
});

export const rawOperatorSchema = z.object({
  onestop_id: z.string(),
  name: text,
  short_name: text,
  agencies: z.array(rawAgencySchema).nullish(),
  feeds: z.array(rawOperatorFeedSchema).nullish(),
});
export type RawOperator = z.infer<typeof rawOperatorSchema>;

/** A stop, from `/stops` or from a route's `route_stops[].stop` (which has fewer fields). */
export const rawStopSchema = z.object({
  id: z.number().int().nonnegative(),
  onestop_id: text,
  stop_name: text,
  geometry: z.object({ type: z.literal('Point'), coordinates: z.array(z.number()).min(2) }),
  parent: z.object({ stop_name: text }).nullish(),
});
export type RawStop = z.infer<typeof rawStopSchema>;

export const rawRouteSchema = z.object({
  /** Transitland's numeric id: unique, unlike `onestop_id`. Our route key. */
  id: z.number().int().nonnegative(),
  onestop_id: text,
  route_short_name: text,
  route_long_name: text,
  /** Basic (0–12) or extended (100–1700) GTFS route type. */
  route_type: z.number().int(),
  route_type_basic: z.number().int().nullish(),
  /** Hex without `#`, often null. */
  route_color: text,
  route_text_color: text,
  feed_version: z
    .object({
      feed: z.object({ id: z.number().int().nullish(), onestop_id: text }).nullish(),
    })
    .nullish(),
  /** Only with include_geometry=true or on /routes/{id}. Checked later by sanitizeLines. */
  geometry: z.unknown().optional(),
  /** Only on /routes/{id}: the stops this exact route record serves (in id order). */
  route_stops: z.array(z.object({ stop: z.unknown() })).nullish(),
});
export type RawRoute = z.infer<typeof rawRouteSchema>;

export const rawFeedSchema = z.object({
  onestop_id: z.string(),
  name: text,
  /**
   * Where the feed is fetched from (`static_current`, `static_historic[]`, `realtime_*`, ...).
   * Read only to spot UK Bus Open Data feeds (bods.ts); a malformed value is dropped, not the feed.
   */
  urls: z.record(z.string(), z.unknown()).nullish().catch(null),
  license: z
    .object({
      attribution_text: text,
      spdx_identifier: text,
      url: text,
      use_without_attribution: text,
      // "yes", "no" or empty (unknown): read for the shop's license check (normalize.ts saleUse).
      commercial_use_allowed: text,
      create_derived_product: text,
    })
    .nullish(),
});
export type RawFeed = z.infer<typeof rawFeedSchema>;

// List responses, with the records still unchecked (parseEach checks them one by one).
export const operatorsEnvelope = z.object({ operators: z.array(z.unknown()), meta: metaSchema });
export const routesEnvelope = z.object({ routes: z.array(z.unknown()), meta: metaSchema });
export const feedsEnvelope = z.object({ feeds: z.array(z.unknown()) });

/** The records that pass `schema`; the others are dropped. */
export function parseEach<T>(records: readonly unknown[], schema: z.ZodType<T>): T[] {
  const out: T[] = [];
  for (const record of records) {
    const result = schema.safeParse(record);
    if (result.success) out.push(result.data);
  }
  return out;
}
