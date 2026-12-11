// UK Bus Open Data Service (BODS) feeds stay hidden until the owner registers this app with the
// Department for Transport (SI 2020/749 reg. 16(2) asks anyone using Bus Open Data in an app to
// register first). TRANSITLAND_ALLOW_BODS=1 shows them. The service (service.ts) applies it to
// network search, one network, route lists and a route's shape and stops.
//
// How a BODS feed is recognised (checked live on 2026-12-11; fixtures/ has the records):
//   - Transitland has one BODS feed, `f-bus~dft~gov~uk` ("United Kingdom Department for
//     Transport Bus Open Data Service"); UK bus operators name it as their feed (all nine UK
//     Stagecoach companies in a search did). Searching feeds for "bus open data" or "dft" finds
//     only it.
//   - Its Onestop id is the one sign in every record we read: an operator's `feeds[]`, a route's
//     `feed_version.feed` and the feed record itself. So search, route lists and routes go by it.
//   - Its URLs (`https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/all/`) and its
//     license URL (`.../guidance/requirements/`) are on bus-data.dft.gov.uk, but only the feed
//     record has them: one more upstream call, made only for a network's credit. There they are
//     a second check, in case the feed's id ever changes.
//   - Its license fields say nothing BODS-specific (no SPDX id, no attribution text, "use without
//     attribution: yes"), so they are not used.

import { NetworkError } from '@/domain/network';
import { gtfsFeedIds } from './normalize';
import type { RawFeed, RawOperator, RawRoute } from './schemas';

/** Transitland's Onestop id of the BODS feed. */
export const BODS_FEED_ID = 'f-bus~dft~gov~uk';

/** Where BODS publishes its data and its terms. */
export const BODS_HOST = 'bus-data.dft.gov.uk';

/** The environment variable that shows BODS feeds anyway (once the app is registered). */
export const ALLOW_BODS_ENV = 'TRANSITLAND_ALLOW_BODS';

/** True only when TRANSITLAND_ALLOW_BODS is exactly "1". */
export function bodsAllowedFromEnv(env: Readonly<Record<string, string | undefined>>): boolean {
  return env[ALLOW_BODS_ENV]?.trim() === '1';
}

/** True for the BODS feed's Onestop id (and any `~` variant of it, such as a realtime feed). */
export function isBodsFeedId(id: string | null | undefined): boolean {
  return id === BODS_FEED_ID || (id?.startsWith(`${BODS_FEED_ID}~`) ?? false);
}

function isBodsUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value === '') return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === BODS_HOST || host.endsWith(`.${BODS_HOST}`);
  } catch {
    return false;
  }
}

/** True for a feed record that is BODS: by its Onestop id, or by a URL on bus-data.dft.gov.uk. */
export function isBodsFeed(feed: RawFeed): boolean {
  if (isBodsFeedId(feed.onestop_id)) return true;
  const urls = Object.values(feed.urls ?? {}).flatMap((value) =>
    Array.isArray(value) ? (value as unknown[]) : [value],
  );
  return [...urls, feed.license?.url].some(isBodsUrl);
}

/**
 * True when all of an operator's data is BODS: it lists GTFS feeds and every one is BODS. An
 * operator that also has other feeds stays; only its BODS routes are hidden.
 */
export function isBodsOperator(operator: RawOperator): boolean {
  const ids = gtfsFeedIds(operator);
  return ids.length > 0 && ids.every(isBodsFeedId);
}

/** True for a route record from a BODS feed. */
export function isBodsRoute(route: RawRoute): boolean {
  return isBodsFeedId(route.feed_version?.feed?.onestop_id);
}

/** The notice for a hidden network or route (a 404, kept briefly like any "not found"). */
export function bodsHidden(what: 'network' | 'route'): NetworkError {
  return new NetworkError(
    'not-found',
    `This ${what}'s data comes from the UK Bus Open Data Service (BODS), which this app does ` +
      'not show until it is registered with the Department for Transport.',
  );
}
