// Ids that cross the app's boundaries: they reach the API proxy, IndexedDB and exported files,
// so each has a strict pattern and a length cap.
//
// Networks use Transitland Onestop ids: <kind>-<geohash>-<name>, for example
//   o-u33d-berlinerverkehrsbetriebe   (operator = network)
//   r-u33dc1-m2                       (route)
//   s-u33dcnrer1-suschönhauseralleeberlin  (stop: names keep letters of any script)
// Some operators have a hand-picked id with no geohash: `o-db~regio~nordost` (DB Regio Nordost),
// `o-db~fernverkehr` (verified 2026-12-29 in /operators?bbox= for Berlin). Network ids accept
// those too, as long as the name has no `-` (so `o-u33d-` stays invalid).
//
// Routes and stops use a *key* the provider picks, because route Onestop ids are not unique
// (verified 2026-12-08: BVG's r-u33d-m8 is both a bus and a tram). The live provider uses
// Transitland's numeric id ("1234567"); the sample provider uses the Onestop id, which is unique
// in its data. Keys are opaque everywhere else: never parse them.

import { z } from 'zod';

/** Longest id or key we accept. Real ones are under 100 characters. */
export const MAX_ID_LENGTH = 200;

// Letters and marks of any script, digits, and ~ @ < > + . _ -. Ids are passed to Transitland as
// URL-encoded query values, never into HTML, file paths or shell commands.
const NAME_CHARS = String.raw`[\p{L}\p{M}\p{N}~@<>+._-]`;
// Geohash alphabet: digits and lowercase letters except a, i, l, o.
const GEOHASH = '[0-9b-hjkmnp-z]{1,12}';

const onestopPattern = (kind: 'r' | 's'): RegExp =>
  new RegExp(`^${kind}-${GEOHASH}-${NAME_CHARS}{1,180}$`, 'u');

// An operator id: geohash and name, or a hand-picked name with no `-` that has a letter or digit.
const NAME_NO_DASH = String.raw`[\p{L}\p{M}\p{N}~@<>+._]`;
const operatorPattern = new RegExp(
  `^o-(?:${GEOHASH}-${NAME_CHARS}{1,180}|(?=${NAME_NO_DASH}*[\\p{L}\\p{N}])${NAME_NO_DASH}{1,180})$`,
  'u',
);

/** A network (Transitland operator) id: `o-…`, with or without a geohash. Unique. */
export const networkIdSchema = z
  .string()
  .max(MAX_ID_LENGTH)
  .regex(operatorPattern, 'Not a valid network id');
export type NetworkId = z.infer<typeof networkIdSchema>;

/** A route's Onestop id (`r-…`), for display and lookups. NOT unique: never use it as a key. */
export const routeOnestopIdSchema = z
  .string()
  .max(MAX_ID_LENGTH)
  .regex(onestopPattern('r'), 'Not a valid route Onestop id');

/** A stop's Onestop id (`s-…`). */
export const stopOnestopIdSchema = z
  .string()
  .max(MAX_ID_LENGTH)
  .regex(onestopPattern('s'), 'Not a valid stop Onestop id');

// At least one letter or digit, so a key is never `.` or `..` (safe in a URL path segment too).
const keyPattern = new RegExp(`^(?=.*[\\p{L}\\p{N}])(?:${NAME_CHARS}|:)+$`, 'u');

/** A route's key: unique within its network, chosen by the provider (see the top). */
export const routeIdSchema = z
  .string()
  .min(1)
  .max(MAX_ID_LENGTH)
  .regex(keyPattern, 'Not a valid route id');
export type RouteId = z.infer<typeof routeIdSchema>;

/** A stop's key: unique within its network, chosen by the provider. */
export const stopIdSchema = z
  .string()
  .min(1)
  .max(MAX_ID_LENGTH)
  .regex(keyPattern, 'Not a valid stop id');
export type StopId = z.infer<typeof stopIdSchema>;

/** A local id we make ourselves (posters, stickers, uploaded assets): letters, digits, - and _. */
export const localIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[0-9a-zA-Z_-]+$/, 'Not a valid id');
export type LocalId = z.infer<typeof localIdSchema>;

/** A new random local id. */
export function newLocalId(): LocalId {
  return crypto.randomUUID();
}
