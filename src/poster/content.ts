// The words a layout prints besides the title: the line-number badge, the facts line and the
// credits. Pure, from the poster document alone.

import { isStopVisible, type Poster } from '@/domain/poster';
import { graphemes } from './fit-frame';

/** Badge names longer than this many characters are shortened. */
const BADGE_CHARS = 7;

/**
 * A route's name short enough for the badge: as it is up to 7 characters, else the initials of
 * its words ("Hammersmith & City" → "H&C"), else its first three letters ("Bakerloo" → "BAK",
 * as TfL abbreviates its lines).
 */
export function badgeName(name: string): string {
  const chars = graphemes(name);
  if (chars.length <= BADGE_CHARS) return name;
  const words = name.split(/\s+/).filter((w) => w.length > 0 && !/^(line|linie)$/i.test(w));
  if (words.length > 1) {
    return words
      .map((w) => (graphemes(w)[0] ?? '').toUpperCase())
      .join('')
      .slice(0, 4);
  }
  return chars.slice(0, 3).join('').toUpperCase();
}

/**
 * Text of the big line badge (the Swiss layout): what the user wrote (`text.badgeText`), else
 * the automatic text (autoBadgeText).
 */
export function lineBadgeText(poster: Poster): string {
  const own = poster.text.badgeText?.trim() ?? '';
  return own === '' ? autoBadgeText(poster) : own;
}

/** The automatic badge text: the route's name, the lines' shared letter, or their count. */
export function autoBadgeText(poster: Pick<Poster, 'routes'>): string {
  const names = poster.routes.map((r) => badgeName(r.shortName.trim() || r.name.trim()));
  if (names.length === 0) return '';
  if (names.length === 1) return names[0] ?? '';
  // U1 … U8 share "U"; M1 … M13 share "M". Only a letter prefix followed by digits counts.
  const prefixes = new Set(names.map((n) => /^([A-Za-z]{1,2})\d/.exec(n)?.[1] ?? ''));
  const [prefix] = [...prefixes];
  if (prefixes.size === 1 && prefix) return prefix;
  return String(names.length);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const NBSP = '\u00a0';

/** Degrees as `52.5200° N` (with a no-break space: it never splits across lines). */
export function formatCoordinate(value: number, positive: string, negative: string): string {
  return `${Math.abs(value).toFixed(4)}°${NBSP}${value >= 0 ? positive : negative}`;
}

/**
 * The facts line: "8 lines · 158 stations · 52.5200° N 13.4050° E". Hidden stops (kept so they
 * can come back) are not counted.
 */
export function posterFacts(poster: Poster): string {
  const parts: string[] = [];
  if (poster.routes.length > 0) parts.push(plural(poster.routes.length, 'line', 'lines'));
  const shown = poster.stops.filter(isStopVisible).length;
  if (shown > 0) {
    const rail =
      poster.routes.length > 0 &&
      poster.routes.every((r) => r.mode !== 'bus' && r.mode !== 'coach' && r.mode !== 'trolleybus');
    parts.push(rail ? plural(shown, 'station', 'stations') : plural(shown, 'stop', 'stops'));
  }
  const [lon, lat] = poster.view.center;
  parts.push(`${formatCoordinate(lat, 'N', 'S')}${NBSP}${NBSP}${formatCoordinate(lon, 'E', 'W')}`);
  return parts.join(' · ');
}

/**
 * The credit line: the network's data credit and the map's, joined. Live networks with no
 * required credit still name their source.
 */
export function posterAttribution(poster: Poster, mapAttribution: string | null): string {
  const parts: string[] = [];
  const network = poster.network;
  if (network?.attribution) parts.push(network.attribution.trim());
  else if (network) parts.push(`Transit data: ${network.name}, via Transitland`);
  if (mapAttribution) parts.push(`Map: ${mapAttribution}`);
  return parts.join(' · ');
}
