// Test helpers: recorded Transitland responses from fixtures/ (recorded 2026-12-08 with the
// owner's key; no key or other secret is in them), and small utilities. Used only by tests.

import { readFileSync } from 'node:fs';
import { NetworkError } from '@/domain/network';

/** The fixtures in fixtures/, by name. */
export const FIXTURES = {
  operatorsBvg: 'operators_search_bvg.json',
  routesPage1: 'routes_list_page1_with_meta_after.json',
  routesLastPage: 'routes_list_last_page_no_meta.json',
  ubahnTwoFeeds: 'routes_geometry_berlin_ubahn_two_feeds.json',
  bus100Detail: 'route_detail_with_route_stops_bus100.json',
  feedDelfi: 'feeds_delfi_license.json',
  // feed_versions trimmed to two entries; the rest is as recorded.
  feedVbb: 'feeds_vbb_nonascii_id.json',
  stopsU1TwoFeeds: 'stops_served_by_u1_two_feeds.json',
  // UK Bus Open Data (bods.ts). Recorded 2026-12-11: the search trimmed to three operators
  // (agency geometries dropped), the feed without its feed_versions and feed_state.
  operatorsStagecoach: 'operators_search_stagecoach_bods.json',
  feedBods: 'feeds_bods_license.json',
  // Synthetic, in the recorded shape: two BODS route records and one from another feed, and
  // one BODS route's detail.
  routesBods: 'routes_list_bods_synthetic.json',
  routeBodsDetail: 'route_detail_bods_synthetic.json',
  // Operators in central Berlin (`/operators?bbox=13.35,52.49,13.45,52.54`), recorded
  // 2026-12-29: 10 of the 33 kept, each agency's polygon replaced by its bounding rectangle.
  // o-gc-flixbus lists only the BODS feed.
  operatorsBerlinArea: 'operators_bbox_berlin_mitte.json',
} as const;

/** The parsed JSON of a fixture. */
export function fixture(name: keyof typeof FIXTURES): unknown {
  return JSON.parse(readFileSync(new URL(`fixtures/${FIXTURES[name]}`, import.meta.url), 'utf8'));
}

/** The raw text of a fixture file (for non-JSON bodies). */
export function fixtureText(file: string): string {
  return readFileSync(new URL(`fixtures/${file}`, import.meta.url), 'utf8');
}

/** The URL a fetch mock was called with. */
export function urlOf(input: string | URL | Request): URL {
  return input instanceof Request ? new URL(input.url) : new URL(input);
}

/** The NetworkError a promise rejects with (fails the test if it resolves or throws another). */
export async function networkFailure(promise: Promise<unknown>): Promise<NetworkError> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof NetworkError))
    throw new Error(`Expected a NetworkError, got ${String(error)}`);
  return error;
}
