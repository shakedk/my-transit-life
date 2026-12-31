// Transitland records → our contract (src/domain/network.ts). Pure functions, no I/O.
//
// What the raw data looks like (fixtures/ beside this file, recorded 2026-12-08):
//   - one operator can publish through several feeds: BVG's routes come from both the DELFI
//     feed and the VBB feed, with the same route Onestop ids but different shapes and colors;
//   - one feed can hold the same line several times (the UK's BODS feed has one record per
//     timetable, plus a short variant with another Onestop id);
//   - route Onestop ids are not unique (BVG's r-u33d-m8 is a bus and a tram), so routes are keyed
//     by Transitland's numeric id;
//   - colors are hex without '#', and often null;
//   - route_type uses the extended GTFS codes (700 bus, 900 tram, 400 U-Bahn) or the basic ones.

import type { HexColor } from '@/domain/geo';
import { TRANSITLAND_CREDIT, type SaleUse } from '@/domain/network';
import { networkIdSchema, routeOnestopIdSchema, stopOnestopIdSchema } from '@/domain/ids';
import {
  MAX_LIST_RESULTS,
  MODE_ORDER,
  NetworkError,
  routeModeFromGtfs,
  type NetworkSummary,
  type RouteGeometry,
  type RouteMode,
  type RouteSummary,
  type StopSummary,
} from '@/domain/network';
import { sanitizeLines, sortAlongLine, toLonLat, toMultiLineString } from '../geo';
import {
  parseEach,
  rawStopSchema,
  type RawFeed,
  type RawOperator,
  type RawRoute,
  type RawStop,
} from './schemas';

/** Longest name we keep (the contract's limit). */
const MAX_NAME = 200;
/** Longest attribution (the contract's limit). */
const MAX_ATTRIBUTION = 500;
/** Most networks one search returns. */
export const MAX_SEARCH_RESULTS = 50;

/** The credit for Transitland itself (src/domain/network.ts), added to every live attribution. */
export { TRANSITLAND_CREDIT };

/** Added to a credit we could not complete, so the poster itself tells its reader to check. */
export const LICENSE_CHECK_NOTE = 'Check the data license before printing:';

/** Until the feeds' licenses are read (getNetwork), search results carry this credit. */
export const GENERIC_ATTRIBUTION = `Transit data from the operator's open data feeds, via Transitland (transit.land/terms). ${LICENSE_CHECK_NOTE} https://www.transit.land`;

// --- Small helpers -----------------------------------------------------------------------------

/** Text with runs of whitespace collapsed, trimmed and cut to `max` characters; '' for null. */
export function cleanText(value: string | null | undefined, max = MAX_NAME): string {
  let text = (value ?? '').replaceAll(/\s+/gu, ' ').trim();
  if (text.length > max) {
    text = text.slice(0, max);
    // Never leave half of a surrogate pair (an emoji cut in two) at the end.
    if (/[\uD800-\uDBFF]$/u.test(text)) text = text.slice(0, -1);
    text = text.trimEnd();
  }
  return text;
}

/** A GTFS color ("7DAD4C" or "#7dad4c") as "#7DAD4C", or null when missing or malformed. */
export function toHexColor(value: string | null | undefined): HexColor | null {
  const hex = (value ?? '').trim().replace(/^#/u, '');
  return /^[0-9a-fA-F]{6}$/u.test(hex) ? `#${hex.toUpperCase()}` : null;
}

/** The mode for a route: its route_type, or route_type_basic when route_type is unknown. */
export function routeMode(routeType: number, routeTypeBasic?: number | null): RouteMode {
  const mode = routeModeFromGtfs(routeType);
  if (mode === 'other' && routeTypeBasic != null) return routeModeFromGtfs(routeTypeBasic);
  return mode;
}

function validOrNull(schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) {
  return typeof value === 'string' && schema.safeParse(value).success ? value : null;
}

// --- Networks ----------------------------------------------------------------------------------

/** "Berlin, Germany" from an operator's agency places, or null. */
export function placeOf(operator: RawOperator): string | null {
  const places = (operator.agencies ?? []).flatMap((agency) => agency.places ?? []);
  const place =
    places.find((p) => p.city_name) ?? places.find((p) => p.adm1_name || p.adm0_name) ?? null;
  if (!place) return null;
  const parts = [place.city_name ?? place.adm1_name, place.adm0_name].filter(
    (part): part is string => Boolean(part?.trim()),
  );
  return cleanText([...new Set(parts)].join(', ')) || null;
}

/** A network summary, or null when the operator's Onestop id is not one we accept. */
export function toNetworkSummary(
  operator: RawOperator,
  attribution: string = GENERIC_ATTRIBUTION,
): NetworkSummary | null {
  if (!networkIdSchema.safeParse(operator.onestop_id).success) return null;
  const shortName = cleanText(operator.short_name) || null;
  return {
    id: operator.onestop_id,
    name: cleanText(operator.name) || shortName || operator.onestop_id,
    shortName,
    place: placeOf(operator),
    source: 'transitland',
    attribution: cleanText(attribution, MAX_ATTRIBUTION),
  };
}

/** Search results: valid operators only, each once, at most MAX_SEARCH_RESULTS. */
export function toNetworkList(operators: readonly RawOperator[]): NetworkSummary[] {
  const seen = new Set<string>();
  const out: NetworkSummary[] = [];
  for (const operator of operators) {
    const summary = toNetworkSummary(operator);
    if (!summary || seen.has(summary.id)) continue;
    seen.add(summary.id);
    out.push(summary);
    if (out.length === MAX_SEARCH_RESULTS) break;
  }
  return out;
}

/** The onestop ids of an operator's static GTFS feeds (realtime feeds carry no routes). */
export function gtfsFeedIds(operator: RawOperator): string[] {
  const ids = (operator.feeds ?? [])
    .filter((feed) => (feed.spec ?? 'GTFS').toUpperCase() === 'GTFS')
    .map((feed) => feed.onestop_id);
  return [...new Set(ids)];
}

function hostOf(url: string | null | undefined): string | null {
  try {
    return url ? new URL(url).host || null : null;
  } catch {
    return null;
  }
}

/** Cuts text to `max` characters at a sentence end when it can, else with an ellipsis. */
function capAttribution(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const end = cut.lastIndexOf('. ');
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

export interface CreditInput {
  /** The operator's name: credited when none of its feeds asks for a text of its own. */
  operatorName: string;
  /** The operator's Onestop id, for the "check the data license" link. */
  operatorId: string;
  /** The license records we could read, one per feed. */
  feeds: readonly RawFeed[];
  /** True when some of the operator's feeds were not read (a failed lookup, or too many). */
  missing: boolean;
}

export interface Credit {
  /** The credit text, at most MAX_ATTRIBUTION characters. */
  text: string;
  /**
   * False when the text may lack a credit some license asks for (a license we could not read,
   * one with no terms recorded, or text cut to fit). The text then ends with LICENSE_CHECK_NOTE
   * and a link, and the answer must not be cached for long.
   */
  complete: boolean;
}

/** Where a reader can check an operator's feeds and their licenses. */
export function licensePage(operatorId: string): string {
  return `https://www.transit.land/operators/${encodeURIComponent(operatorId)}`;
}

/**
 * The credit a poster must show for an operator's data, from its feeds' licenses: each feed's
 * own attribution text when it has one; else, when the license needs attribution, the feed's
 * name (or its license page's host) and license id; with nothing asked, the operator's name.
 * Always ends with the Transitland credit, and with a "check the data license" note when the
 * credit may be incomplete.
 */
export function networkCredit({ operatorName, operatorId, feeds, missing }: CreditInput): Credit {
  const parts: string[] = [];
  let unknownTerms = false;
  for (const feed of feeds) {
    const license = feed.license;
    const own = cleanText(license?.attribution_text, MAX_ATTRIBUTION);
    if (own) {
      parts.push(/[.!?]$/u.test(own) ? own : `${own}.`);
      continue;
    }
    const without = cleanText(license?.use_without_attribution).toLowerCase();
    if (without === 'yes') continue;
    const spdx = cleanText(license?.spdx_identifier);
    // No license id, no terms page and no answer on attribution: we can't know what it asks.
    if (!spdx && !cleanText(license?.url) && without !== 'no') unknownTerms = true;
    const label = cleanText(feed.name) || hostOf(license?.url) || feed.onestop_id;
    parts.push(`Data: ${label}${spdx ? `, ${spdx}` : ''}.`);
  }
  if (parts.length === 0) {
    const name = cleanText(operatorName);
    if (name) parts.push(`Data: ${/[.!?]$/u.test(name) ? name : `${name}.`}`);
  }
  const credit = [...new Set(parts), TRANSITLAND_CREDIT].join(' ');
  const note = `${LICENSE_CHECK_NOTE} ${licensePage(operatorId)}`;
  const fits = credit.length <= MAX_ATTRIBUTION;
  if (!missing && !unknownTerms && fits) return { text: credit, complete: true };
  const room = Math.max(0, MAX_ATTRIBUTION - note.length - 1);
  const text = `${capAttribution(credit, room)} ${note}`.trim();
  return { text: capAttribution(text, MAX_ATTRIBUTION), complete: false };
}

/**
 * Open licenses that allow commercial use and derived works (with credit). A feed with one of
 * these and an empty answer counts as "yes": many feeds fill in the license id but not the flags.
 * ODbL is here because a poster is a "Produced Work", not a derived database.
 */
const OPEN_LICENSES = new Set([
  'cc0-1.0',
  'pddl-1.0',
  'cc-by-2.0',
  'cc-by-2.5',
  'cc-by-3.0',
  'cc-by-4.0',
  'odc-by-1.0',
  'odbl-1.0',
  'ogl-uk-3.0',
  'dl-de-by-2.0',
  'dl-de-zero-2.0',
  'etalab-2.0',
]);

/** Creative Commons Attribution (not NonCommercial, not NoDerivatives) or CC0, by URL. */
const OPEN_LICENSE_URL =
  /^https?:\/\/creativecommons\.org\/(?:licenses\/by\/\d|publicdomain\/zero\/)/iu;

function isOpenLicense(license: RawFeed['license']): boolean {
  const spdx = cleanText(license?.spdx_identifier).toLowerCase();
  return OPEN_LICENSES.has(spdx) || OPEN_LICENSE_URL.test(cleanText(license?.url));
}

/**
 * May prints made with an operator's data be sold? `forbidden` when a feed's license says no to
 * commercial use or to derived products; `allowed` when every feed says yes to both (an empty
 * answer counts as yes under an open license) and none was missed; else `unknown`.
 */
export function saleUse(feeds: readonly RawFeed[], missing: boolean): SaleUse {
  let unknown = missing || feeds.length === 0;
  for (const feed of feeds) {
    const open = isOpenLicense(feed.license);
    for (const answer of [
      feed.license?.commercial_use_allowed,
      feed.license?.create_derived_product,
    ]) {
      const value = cleanText(answer).toLowerCase();
      if (value === 'no') return 'forbidden';
      if (value !== 'yes' && !open) unknown = true;
    }
  }
  return unknown ? 'unknown' : 'allowed';
}

// --- Routes ------------------------------------------------------------------------------------

function feedOf(route: RawRoute): string {
  return route.feed_version?.feed?.onestop_id ?? '';
}

/**
 * The operator's feeds, best first: the one with the most routes, then the one with the most
 * colors, then the oldest (lowest Transitland feed id). When the same line comes from two feeds
 * we keep the best feed's record, so one network's stops share one feed's ids.
 */
export function rankFeeds(routes: readonly RawRoute[]): string[] {
  const stats = new Map<string, { count: number; colored: number; feedId: number }>();
  for (const route of routes) {
    const key = feedOf(route);
    const stat = stats.get(key) ?? { count: 0, colored: 0, feedId: Number.POSITIVE_INFINITY };
    stat.count += 1;
    if (toHexColor(route.route_color)) stat.colored += 1;
    stat.feedId = Math.min(stat.feedId, route.feed_version?.feed?.id ?? Number.POSITIVE_INFINITY);
    stats.set(key, stat);
  }
  return [...stats.entries()]
    .toSorted(
      ([ka, a], [kb, b]) =>
        b.count - a.count ||
        b.colored - a.colored ||
        a.feedId - b.feedId ||
        (ka < kb ? -1 : ka > kb ? 1 : 0),
    )
    .map(([key]) => key);
}

/** Routes with the same key are the same line for a rider (same mode and names). */
export function routeKey(route: RawRoute): string {
  const mode = routeMode(route.route_type, route.route_type_basic);
  const short = cleanText(route.route_short_name).toLowerCase();
  const long = cleanText(route.route_long_name).toLowerCase();
  if (!short && !long) return `${mode}|#${route.onestop_id ?? route.id}`;
  return `${mode}|${short}|${long}`;
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Sorts for display: by mode, then short name ("M2" before "M10"; empty names last). */
export function compareRoutes(a: RouteSummary, b: RouteSummary): number {
  return (
    MODE_ORDER.indexOf(a.mode) - MODE_ORDER.indexOf(b.mode) ||
    Number(a.shortName === '') - Number(b.shortName === '') ||
    collator.compare(a.shortName, b.shortName) ||
    collator.compare(a.longName, b.longName) ||
    collator.compare(a.id, b.id)
  );
}

function toRouteSummary(route: RawRoute, networkId: string): RouteSummary {
  return {
    id: String(route.id),
    onestopId: validOrNull(routeOnestopIdSchema, route.onestop_id),
    networkId,
    shortName: cleanText(route.route_short_name),
    longName: cleanText(route.route_long_name),
    mode: routeMode(route.route_type, route.route_type_basic),
    color: toHexColor(route.route_color),
    textColor: toHexColor(route.route_text_color),
  };
}

/**
 * An operator's route records (every page, every feed) → one summary per line, sorted for
 * display. Duplicates merge: the same numeric id once; the same line (routeKey) once, taken
 * from the best feed (rankFeeds), then from its most common Onestop id, then the lowest id.
 * When the kept record has no color, another record of the same line lends its color.
 */
export function normalizeRoutes(records: readonly RawRoute[], networkId: string): RouteSummary[] {
  const byId = new Map<number, RawRoute>();
  for (const record of records) if (!byId.has(record.id)) byId.set(record.id, record);
  const routes = [...byId.values()];
  const feedRank = new Map(rankFeeds(routes).map((feed, rank) => [feed, rank]));

  const groups = new Map<string, RawRoute[]>();
  for (const route of routes) {
    const key = routeKey(route);
    const group = groups.get(key);
    if (group) group.push(route);
    else groups.set(key, [route]);
  }

  const summaries: RouteSummary[] = [];
  for (const group of groups.values()) {
    const onestopCount = new Map<string, number>();
    for (const r of group) {
      const id = r.onestop_id ?? '';
      onestopCount.set(id, (onestopCount.get(id) ?? 0) + 1);
    }
    const ranked = group.toSorted(
      (a, b) =>
        (feedRank.get(feedOf(a)) ?? 0) - (feedRank.get(feedOf(b)) ?? 0) ||
        (onestopCount.get(b.onestop_id ?? '') ?? 0) - (onestopCount.get(a.onestop_id ?? '') ?? 0) ||
        a.id - b.id,
    );
    const summary = toRouteSummary(ranked[0]!, networkId);
    if (!summary.color) {
      const lender = ranked.find((r) => toHexColor(r.route_color));
      if (lender) {
        summary.color = toHexColor(lender.route_color);
        summary.textColor = toHexColor(lender.route_text_color);
      }
    }
    summaries.push(summary);
  }
  return summaries.toSorted(compareRoutes).slice(0, MAX_LIST_RESULTS);
}

// --- One route: shape and stops ----------------------------------------------------------------

/** A stop summary, or null without a usable position. */
export function toStopSummary(stop: RawStop): StopSummary | null {
  const position = toLonLat(stop.geometry.coordinates);
  if (!position) return null;
  const station = cleanText(stop.parent?.stop_name) || null;
  return {
    id: String(stop.id),
    onestopId: validOrNull(stopOnestopIdSchema, stop.onestop_id),
    name: cleanText(stop.stop_name) || station || `Stop ${stop.id}`,
    station,
    position,
  };
}

/** Valid stops, each id once, in input order. */
export function normalizeStops(stops: readonly RawStop[]): StopSummary[] {
  const seen = new Set<string>();
  const out: StopSummary[] = [];
  for (const raw of stops) {
    const stop = toStopSummary(raw);
    if (!stop || seen.has(stop.id)) continue;
    seen.add(stop.id);
    out.push(stop);
  }
  return out;
}

/** A route's shape and its stops, ready for the API. */
export interface RouteDetail {
  geometry: RouteGeometry;
  stops: StopSummary[];
}

/**
 * One route record from `/routes/{id}` → its geometry (cleaned, longest line first) and its
 * stops sorted along that longest line (Transitland lists them in id order).
 * Throws NetworkError('not-found') when the route has no usable shape.
 */
export function normalizeRouteDetail(route: RawRoute): RouteDetail {
  const lines = sanitizeLines(route.geometry);
  const multi = toMultiLineString(lines);
  if (!multi) throw new NetworkError('not-found', 'This route has no shape to draw.');
  const rawStops = parseEach(
    (route.route_stops ?? []).map((entry) => entry.stop),
    rawStopSchema,
  );
  const stops = sortAlongLine(normalizeStops(rawStops), lines[0]!, (stop) => stop.position);
  return {
    geometry: { routeId: String(route.id), geometry: multi },
    stops: stops.slice(0, MAX_LIST_RESULTS),
  };
}
