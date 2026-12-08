// Test helpers: recorded Transitland responses from fixtures/ (recorded 2026-12-08 with the
// owner's key; no key or other secret is in them), and small utilities. Used only by tests.

import { readFileSync } from 'node:fs';
import { NetworkError } from '@/domain/network';

/** The fixtures in fixtures/, by name. */
export const FIXTURES = {
  operatorsBvg: 'operators_search_bvg.json',
  operatorsLondon: 'operators_by_onestop_id_london_underground.json',
  routesPage1: 'routes_list_page1_with_meta_after.json',
  routesLastPage: 'routes_list_last_page_no_meta.json',
  ubahnTwoFeeds: 'routes_geometry_berlin_ubahn_two_feeds.json',
  londonDuplicates: 'routes_geometry_london_underground_duplicate_records.json',
  bus100Detail: 'route_detail_with_route_stops_bus100.json',
  feedDelfi: 'feeds_delfi_license.json',
  // feed_versions trimmed to two entries; the rest is as recorded.
  feedVbb: 'feeds_vbb_nonascii_id.json',
  stopsU1TwoFeeds: 'stops_served_by_u1_two_feeds.json',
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
