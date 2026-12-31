// What /api/places asks of Geoapify, answered in our contract's shape. One upstream call per
// new search (Geoapify's free plan counts each autocomplete request as one credit, 3,000 a day).
// Every answer is cached for a day by its search text (trimmed, spaces collapsed, lower case),
// language and `near` point (the map's center on a 0.5° grid, sent as Geoapify's proximity bias); identical searches at the same time share one call. Every call is charged to the
// asking client and to the place-search budget (context.ts) first.

import { formatNear, roundNear, type Place } from '@/domain/area';
import { NetworkError } from '@/domain/network';
import { AsyncCache } from '../async-cache';
import type { UpstreamCall } from '../transitland/service';
import type { UpstreamBudget } from '../upstream-budget';
import type { GeoapifyClient, GeoapifyParams } from './client';
import { autocompleteEnvelope, rawPlaceResultSchema, toPlaces } from './places';
import { parseEach } from '../transitland/schemas';

const HOUR = 3_600_000;

/** How long a search's answer stays cached on the server. */
export const PLACES_TTL_MS = 24 * HOUR;
/** Most bytes of answers kept (six places are about 1 KB). */
export const PLACES_CACHE_BYTES = 2 << 20;
/**
 * Results asked of Geoapify for one search. More than MAX_PLACES, because streets and other
 * results we drop come back too; the credit cost is the same.
 */
export const UPSTREAM_LIMIT = 20;

export interface PlacesService {
  /**
   * Places for `text` (already checked: 2 to 80 characters), names in `lang` when given (an ISO
   * 639-1 code). At most MAX_PLACES; empty when nothing matches.
   */
  searchPlaces(
    text: string,
    lang: string | null,
    call?: UpstreamCall,
    near?: readonly [number, number] | null,
  ): Promise<Place[]>;
}

export interface PlacesServiceOptions {
  client: GeoapifyClient;
  /** What upstream calls may cost (per client, everyone, per day). None: no limit (tests). */
  budget?: UpstreamBudget;
  /** The cache's clock, in milliseconds. */
  now?: () => number;
}

/** The client charged when a call names nobody (only tests and scripts do that). */
const NOBODY: UpstreamCall = { client: 'server' };

/** A search as the cache and Geoapify see it: trimmed, spaces collapsed, lower case. */
export function normalizePlaceText(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim().toLowerCase();
}

export function createPlacesService(options: PlacesServiceOptions): PlacesService {
  const { client, budget, now } = options;
  const searches = new AsyncCache<Place[]>({
    maxBytes: PLACES_CACHE_BYTES,
    ttlMs: PLACES_TTL_MS,
    notFoundTtlMs: 10 * 60_000,
    ...(now ? { now } : {}),
  });

  return {
    searchPlaces(text, lang, call = NOBODY, near = null) {
      const query = normalizePlaceText(text);
      // Rounded again here: the cache key and Geoapify see only the grid point.
      const point = near ? roundNear(near) : null;
      const where = point ? formatNear(point) : '-';
      return searches.get(`${lang ?? '-'} ${where} ${query}`, async () => {
        budget?.charge(call.client);
        const params: GeoapifyParams = {
          text: query,
          limit: String(UPSTREAM_LIMIT),
          format: 'json',
        };
        if (lang) params.lang = lang;
        // Places near the poster's map first (a hint, not a filter).
        if (point) params.bias = `proximity:${point[0]},${point[1]}`;
        const body = autocompleteEnvelope.safeParse(await client.get('autocomplete', params));
        if (!body.success) {
          throw new NetworkError('upstream', 'Place search sent an answer we could not read.');
        }
        return toPlaces(parseEach(body.data.results, rawPlaceResultSchema));
      });
    },
  };
}
