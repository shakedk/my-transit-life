// Geoapify autocomplete results → the places the picker offers (src/domain/area.ts). Pure
// functions, no I/O.
//
// The answer (format=json, apidocs.geoapify.com, address autocomplete) is `{ results: [...] }`.
// Each result has a `result_type` (unknown, amenity, building, street, suburb, district,
// postcode, city, county, state, country), names (`name`, `formatted`, `address_line1`,
// `address_line2`, `city`, `state`, `country`, ...), `lon` and `lat`, and often a `bbox`
// ({ lon1, lat1, lon2, lat2 }). Everything is untrusted: a result we cannot use is dropped.
//
// The filter. Only areas a poster can show are kept (PLACE_KIND_BY_RESULT_TYPE):
//   city → city (town when its `category` says town, village, hamlet or populated_place: an OSM
//   place point, often a hamlet, not a city boundary), district → district, suburb →
//   neighbourhood, county → region (boroughs and counties).
// The name. For a suburb, Geoapify sometimes puts the city in `name` and the area in `suburb`
// (Brooklyn: name "New York", suburb "Brooklyn"; Le Marais: name "Paris"): then the area's own
// field is the name.
// Duplicates. A place point inside an area of the same name (the "Tel Aviv" point inside the
// city "Tel-Aviv") is dropped.
// Streets, amenities, buildings, postcodes and unknowns are not areas; states and countries are
// far bigger than a poster's map. We do not send Geoapify's `type` parameter: it takes one type
// at a time, and `city` would drop suburbs and districts.

import { z } from 'zod';
import { MAX_PLACES, placeBboxSchema, type Place, type PlaceKind } from '@/domain/area';
import { toLonLat } from '../geo';
import { cleanText } from '../transitland/normalize';

const text = z.string().nullish().catch(null);

export const rawPlaceResultSchema = z.object({
  result_type: z.string(),
  name: text,
  formatted: text,
  address_line1: text,
  address_line2: text,
  city: text,
  district: text,
  suburb: text,
  state: text,
  country: text,
  category: text,
  lon: z.number(),
  lat: z.number(),
  bbox: z
    .object({ lon1: z.number(), lat1: z.number(), lon2: z.number(), lat2: z.number() })
    .nullish()
    .catch(null),
});
export type RawPlaceResult = z.infer<typeof rawPlaceResultSchema>;

/** The answer, with the results still unchecked (each is checked on its own). */
export const autocompleteEnvelope = z.object({ results: z.array(z.unknown()) });

/** The kind of place for each result type we keep; the others are dropped (see the top). */
export const PLACE_KIND_BY_RESULT_TYPE: Readonly<Record<string, PlaceKind>> = {
  city: 'city',
  district: 'district',
  suburb: 'neighbourhood',
  county: 'region',
};

/** How each kind starts the place's detail line. */
const KIND_LABEL: Readonly<Record<PlaceKind, string>> = {
  city: 'City',
  town: 'Town',
  district: 'District',
  neighbourhood: 'Neighbourhood',
  region: 'Region',
};

/** The kind of place, or null for a result the picker does not offer. */
export function placeKind(result: RawPlaceResult): PlaceKind | null {
  const kind = PLACE_KIND_BY_RESULT_TYPE[result.result_type] ?? null;
  if (
    kind === 'city' &&
    /\b(?:town|village|hamlet|populated_place)\b/iu.test(result.category ?? '')
  ) {
    return 'town';
  }
  return kind;
}

/** The place's box from Geoapify's corners, or null when it is missing or malformed. */
export function placeBbox(result: RawPlaceResult): Place['bbox'] {
  const raw = result.bbox;
  if (!raw) return null;
  const west = Math.min(raw.lon1, raw.lon2);
  const east = Math.max(raw.lon1, raw.lon2);
  // A box across the antimeridian would read as most of the world: leave it out.
  if (east - west > 180) return null;
  const box = placeBboxSchema.safeParse([
    west,
    Math.min(raw.lat1, raw.lat2),
    east,
    Math.max(raw.lat1, raw.lat2),
  ]);
  return box.success ? box.data : null;
}

/**
 * The area's own name when Geoapify names a suburb or district by its city (see the top), else
 * null (use `name`).
 */
function areaName(result: RawPlaceResult): string | null {
  const field =
    result.result_type === 'suburb'
      ? result.suburb
      : result.result_type === 'district'
        ? result.district
        : null;
  const own = cleanText(field);
  const name = cleanText(result.name);
  return own && name && name === cleanText(result.city) && own !== name ? own : null;
}

/** One result as a place, or null when it is not one the picker offers or is unusable. */
export function toPlace(result: RawPlaceResult): Place | null {
  const kind = placeKind(result);
  const center = toLonLat([result.lon, result.lat]);
  if (!kind || !center) return null;
  const own = areaName(result);
  const name =
    own ||
    cleanText(result.name) ||
    cleanText(result.address_line1) ||
    cleanText(result.formatted?.split(',')[0]);
  if (!name) return null;
  const line2 = cleanText(result.address_line2);
  const where =
    line2 && line2 !== name
      ? line2
      : [result.city, result.state, result.country]
          .map((part) => cleanText(part))
          .filter((part, i, all) => part && part !== name && all.indexOf(part) === i)
          .join(', ');
  return {
    name,
    detail: cleanText(where ? `${KIND_LABEL[kind]} · ${where}` : KIND_LABEL[kind]),
    kind,
    center,
    bbox: placeBbox(result),
  };
}

/** A name for comparing: lower case, hyphens and spaces alike ("Tel-Aviv" = "tel aviv"). */
const sameName = (name: string) => name.toLowerCase().replaceAll(/[\s‐-―-]+/gu, ' ');

/** True when `place` lies inside an earlier place of the same name (a duplicate point). */
function insideNamesake(place: Place, earlier: readonly Place[]): boolean {
  const [lon, lat] = place.center;
  return earlier.some((other) => {
    if (!other.bbox || sameName(other.name) !== sameName(place.name)) return false;
    const [west, south, east, north] = other.bbox;
    return lon >= west && lon <= east && lat >= south && lat <= north;
  });
}

/** The places in a Geoapify answer's results: kept kinds only, each once, at most MAX_PLACES. */
export function toPlaces(results: readonly RawPlaceResult[]): Place[] {
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const result of results) {
    const place = toPlace(result);
    if (!place) continue;
    const key = `${place.name}|${place.detail}`.toLowerCase();
    if (seen.has(key) || insideNamesake(place, places)) continue;
    seen.add(key);
    places.push(place);
    if (places.length === MAX_PLACES) break;
  }
  return places;
}
