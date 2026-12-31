// Agent A (data) owns this file. Turns provider data into poster pieces (src/domain/poster.ts).
// Pure functions: the editor calls them and puts the result in its store.
//
//   - toPosterNetwork: the network and the credit the poster must show;
//   - toPosterRoute: one route with ONE line, its longest (what transit-braid draws);
//   - toPosterStops: a route's stops, a station's platforms merged into one stop, with labels
//     that drop a suffix every stop repeats ("(Berlin)", "Underground Station");
//   - offLineStopIds: the stops that are not on the line the poster draws (branches, variants);
//   - mergePosterStops / removeRouteStops: keep the poster's stops in step as routes come and go.
//
// One station (sameStation): stops with the same base name within PLATFORM_MERGE_METERS, or
// stops whose base names start one with the other within PREFIX_MERGE_METERS (an interchange
// whose stops name their street: "S+U Alexanderplatz Bhf/Memhardstr." and "S+U Alexanderplatz
// Bhf"). The prefix rule ignores a leading mode ("U ", "S+U ", "S-Bhf "), so "U Alexanderplatz"
// and "S+U Alexanderplatz Bhf" are one interchange, shown with the fuller name (moreComplete).

import type { HexColor, LonLat } from '@/domain/geo';
import type { NetworkSummary, RouteGeometry, RouteSummary, StopSummary } from '@/domain/network';
import {
  POSTER_LIMITS,
  type PosterNetwork,
  type PosterRoute,
  type PosterStop,
} from '@/domain/poster';
import { distanceMeters, distanceToLineMeters, longestLine } from './geometry';

/**
 * How far apart two stops with the same name can be and still be one station on the poster
 * (a station's platforms, one per direction, are usually 10 to 100 m apart).
 */
export const PLATFORM_MERGE_METERS = 250;

/**
 * How far apart two stops can be when one's base name starts with the other's and still be one
 * station: a big interchange's stops are named after their street, and DELFI puts bus 100's "S+U
 * Alexanderplatz Bhf/Memhardstr." about 280 m from the U2's "S+U Alexanderplatz Bhf" (the
 * owner's example). Stops on one street a little farther apart stay two ("Zingster Str." and
 * "Zingster Str./Ribnitzer Str.", 312 m).
 */
export const PREFIX_MERGE_METERS = 300;

/** The shortest base name the prefix rule uses: shorter ones start too many other names. */
const MIN_PREFIX_LENGTH = 4;

/**
 * How far a stop can be from its route's drawn line (the longest one, see toPosterRoute) and
 * still be on it. Platforms sit a few metres off the line's centre; farther stops are on a
 * branch or a variant the poster does not draw.
 */
export const OFF_LINE_METERS = 60;

/**
 * Where a new label sits: `[0, 0]` means "place it for me" (the renderer picks a free spot beside
 * the dot, avoiding other labels and lines); dragging a label stores the user's offset.
 */
export const DEFAULT_LABEL_OFFSET: [number, number] = [0, 0];

/** The poster's network, with the credit it must show. */
export function toPosterNetwork(network: NetworkSummary): PosterNetwork {
  return {
    source: network.source,
    id: network.id,
    name: network.name,
    attribution: network.attribution,
  };
}

/**
 * A poster route from a route and its geometry. `color` is used when the feed has none (see
 * pickRouteColor). The geometry keeps only the longest line, which transit-braid draws; the
 * stops were sorted along that same line.
 */
export function toPosterRoute(
  route: RouteSummary,
  geometry: RouteGeometry,
  color: HexColor,
): PosterRoute {
  if (geometry.routeId !== route.id) {
    throw new Error(`Geometry of route ${geometry.routeId} given for route ${route.id}`);
  }
  const line = longestLine(geometry.geometry.coordinates) ?? geometry.geometry.coordinates[0]!;
  return {
    id: route.id,
    networkId: route.networkId,
    onestopId: route.onestopId,
    shortName: route.shortName,
    name: route.longName || route.shortName,
    mode: route.mode,
    color: route.color ?? color,
    geometry: { type: 'MultiLineString', coordinates: [line] },
  };
}

/** Suffixes we may drop from labels: a parenthesised place, or "… Station". */
const DROPPABLE_SUFFIX = /^ (?:\([^()]+\)|(?:\S+ ){0,2}[Ss]tation)$/u;

/**
 * The suffix that at least 60 % of `names` share and that only qualifies the name ("(Berlin)",
 * "Underground Station"), or null. The longest such suffix wins.
 */
export function sharedSuffix(names: readonly string[]): string | null {
  const unique = [...new Set(names)];
  if (unique.length < 3) return null;
  const counts = new Map<string, number>();
  for (const name of unique) {
    const words = name.split(' ');
    for (let k = 1; k < Math.min(4, words.length); k++) {
      const suffix = ` ${words.slice(-k).join(' ')}`;
      if (DROPPABLE_SUFFIX.test(suffix)) counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  for (const [suffix, count] of counts) {
    if (count >= unique.length * 0.6 && (!best || suffix.length > best.length)) best = suffix;
  }
  return best;
}

/** Label texts for `names`, without the suffix most of them repeat (see sharedSuffix). */
export function stopLabels(names: readonly string[]): string[] {
  const suffix = sharedSuffix(names);
  return names.map((name) =>
    suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length).trimEnd() : name,
  );
}

function average(points: readonly LonLat[]): LonLat {
  let lon = 0;
  let lat = 0;
  for (const [x, y] of points) {
    lon += x;
    lat += y;
  }
  return [lon / points.length, lat / points.length];
}

// Endings that name the kind of stop, its town or its platform, not the stop itself: "(Berlin)",
// "[Tram]", "[Pos 7 Endstelle]", "Underground Station", "Bhf".
const QUALIFIER =
  /\s*(?:\([^()]*\)|\[[^[\]]*\]|\b(?:(?:underground|tube|rail|railway|train|bus|tram|metro|subway|u-bahn|s-bahn)\s+)?station|\bbhf\.?|\bbahnhof)$/iu;

/**
 * A stop name without its qualifiers, folded for comparing: "S+U Zoologischer Garten Bhf
 * (Berlin)" → "s+u zoologischer garten", "U Mehringdamm (Berlin) [Pos 7 Endstelle]" → "u
 * mehringdamm", "South Kenton Underground Station" and "South Kenton Station" → "south kenton".
 * Two stops are the same station when these match, or one starts the other, and they are close
 * (sameStation).
 */
export function baseName(name: string): string {
  let base = name.trim();
  for (let i = 0; i < 4; i++) {
    const stripped = base.replace(QUALIFIER, '').trim();
    if (stripped === base || stripped === '') break;
    base = stripped;
  }
  return base.replaceAll(/\s+/gu, ' ').toLowerCase();
}

/** A Berlin-style mode prefix on a base name: "u ", "s ", "s+u ", "u-bhf ", "s-bahnhof ". */
const MODE_PREFIX = /^(s\+u|u\+s|s|u)(?:-(?:bhf\.?|bahnhof))?\s+(?=\S)/u;

/** A lettered street, not a mode: "U St NW" and "S St NW" are two streets in Washington. */
const LETTERED_STREET =
  /^[su]\s+(?:st|street|ave?|avenue|rd|road|blvd|dr|drive|ln|lane|pl|place|ct|court|way|ter|terrace|pkwy|hwy|sq|square)\b/u;

function modePrefix(base: string): RegExpExecArray | null {
  return LETTERED_STREET.test(base) ? null : MODE_PREFIX.exec(base);
}

/**
 * A base name (baseName) without its leading mode prefix: "s+u alexanderplatz" → "alexanderplatz",
 * "u-bhf mehringdamm" → "mehringdamm". baseName already dropped a trailing "Bhf" or "Bahnhof".
 * sameStation's prefix rule compares these, so the mode never keeps an interchange apart.
 */
export function withoutModePrefix(base: string): string {
  const prefix = modePrefix(base);
  return prefix ? base.slice(prefix[0].length) : base;
}

/** How many modes a base name's prefix names: 2 for "s+u …", 1 for "u …" or "s-bhf …", else 0. */
function prefixModes(base: string): number {
  return modePrefix(base)?.[1]?.split('+').length ?? 0;
}

/**
 * True when stop name `a` says more than `b` about the same station: their names differ only by
 * the mode prefix (and a trailing "Bhf"), and `a`'s prefix names more modes. "S+U Alexanderplatz
 * Bhf" is more complete than "U Alexanderplatz (Berlin) [Tram]"; a merged stop shows it.
 */
export function moreComplete(a: string, b: string): boolean {
  const baseA = baseName(a);
  const baseB = baseName(b);
  const core = withoutModePrefix(baseA);
  return (
    core !== '' && core === withoutModePrefix(baseB) && prefixModes(baseA) > prefixModes(baseB)
  );
}

/**
 * True when base name `long` starts with base name `short` and goes on as a new word or after a
 * separator: "s+u alexanderplatz bhf/memhardstr." starts with "s+u alexanderplatz", but
 * "u kurfürstendamm" does not start with "u kurfürsten".
 */
export function startsWithName(long: string, short: string): boolean {
  if (short.length < MIN_PREFIX_LENGTH || long.length <= short.length) return false;
  if (!long.startsWith(short)) return false;
  const word = /[\p{L}\p{N}]/u;
  return !(
    word.test(short.at(-1)!) && word.test(String.fromCodePoint(long.codePointAt(short.length)!))
  );
}

interface Placed {
  name: string;
  position: LonLat;
}

/**
 * True when two stops are one station on the poster: the same base name within
 * PLATFORM_MERGE_METERS (a station's platforms), or, within PREFIX_MERGE_METERS, base names of
 * which one starts the other (an interchange's stops named after their street), or that match
 * or start one another once their mode prefixes are gone ("U Alexanderplatz" and "S+U
 * Alexanderplatz Bhf").
 */
export function sameStation(a: Placed, b: Placed): boolean {
  const meters = distanceMeters(a.position, b.position);
  if (meters > Math.max(PLATFORM_MERGE_METERS, PREFIX_MERGE_METERS)) return false;
  const nameA = baseName(a.name);
  const nameB = baseName(b.name);
  if (nameA === nameB) return meters <= PLATFORM_MERGE_METERS;
  if (meters > PREFIX_MERGE_METERS) return false;
  if (startsWithName(nameA, nameB) || startsWithName(nameB, nameA)) return true;
  const coreA = withoutModePrefix(nameA);
  const coreB = withoutModePrefix(nameB);
  return (
    (coreA !== '' && coreA === coreB) ||
    startsWithName(coreA, coreB) ||
    startsWithName(coreB, coreA)
  );
}

interface StationGroup {
  /** The station's first stop along the route: its id becomes the poster stop's. */
  first: Placed & { id: string };
  /** The poster stop's name: the first stop's, or a more complete one (moreComplete). */
  name: string;
  /** The label of the most complete name, else the shortest label among its stops. */
  label: string;
  /** Where each of its stops (platforms) is. */
  points: LonLat[];
}

/** A route's stops (in route order) grouped into stations (sameStation), up to the stop cap. */
function stationGroups(stops: readonly StopSummary[]): StationGroup[] {
  const named = stops.map((stop) => ({ ...stop, name: stop.station ?? stop.name }));
  const labels = stopLabels(named.map((stop) => stop.name));
  const groups: StationGroup[] = [];
  named.forEach((stop, i) => {
    const label = labels[i]!;
    const group = groups.find((g) => sameStation(g.first, stop));
    if (!group) {
      groups.push({ first: stop, name: stop.name, label, points: [stop.position] });
      return;
    }
    group.points.push(stop.position);
    if (moreComplete(stop.name, group.name)) {
      group.name = stop.name;
      group.label = label;
    } else if (label.length < group.label.length && !moreComplete(group.name, stop.name)) {
      group.label = label;
    }
  });
  return groups.slice(0, POSTER_LIMITS.stops);
}

/**
 * Poster stops for a route's stops (in route order), each served by `routeId`. Stops of the same
 * station (sameStation) become one stop at their middle, keyed by the first one's id, with the
 * most complete name (moreComplete) or else the shortest of their labels. Labels are visible and
 * placed automatically.
 */
export function toPosterStops(stops: readonly StopSummary[], routeId: string): PosterStop[] {
  return stationGroups(stops).map((group) => ({
    id: group.first.id,
    name: group.name.slice(0, POSTER_LIMITS.name),
    position: average(group.points),
    routeIds: [routeId],
    dot: null,
    label: {
      text: group.label.slice(0, POSTER_LIMITS.label),
      visible: true,
      offset: [...DEFAULT_LABEL_OFFSET],
      anchor: 'start',
    },
  }));
}

/**
 * Which of the poster stops toPosterStops(stops, …) makes are off `route`'s drawn line (its
 * longest, see toPosterRoute): none of their platforms is within OFF_LINE_METERS of it. They
 * sit on a branch or a variant the poster does not draw, so the editor adds them hidden and says
 * so (LoadedRoute.offLineStopIds in provider.ts). Takes the route's own stops, as given to
 * toPosterStops, and returns poster stop ids, in route order. None for a route without a line.
 */
export function offLineStopIds(route: PosterRoute, stops: readonly StopSummary[]): string[] {
  const line = longestLine(route.geometry.coordinates);
  if (!line || line.length === 0) return [];
  return stationGroups(stops)
    .filter((group) =>
      group.points.every((point) => distanceToLineMeters(point, line) > OFF_LINE_METERS),
    )
    .map((group) => group.first.id);
}

/**
 * The poster's stops after adding a route's stops (from toPosterStops). A stop the poster already
 * has (same id, or the same station: an interchange) keeps its place and label and gains the new
 * route; other stops are added, up to POSTER_LIMITS.stops. When the new stop's name is more
 * complete ("S+U Alexanderplatz Bhf" for "U Alexanderplatz", moreComplete), the stop takes that
 * name, and its label too unless the user renamed it (a label that no longer starts its name).
 */
export function mergePosterStops(
  existing: readonly PosterStop[],
  incoming: readonly PosterStop[],
): PosterStop[] {
  const out = existing.map((stop) => ({ ...stop, routeIds: [...stop.routeIds] }));
  for (const stop of incoming) {
    const match = out.find((s) => s.id === stop.id) ?? out.find((s) => sameStation(s, stop));
    if (match) {
      for (const routeId of stop.routeIds) {
        if (!match.routeIds.includes(routeId)) match.routeIds.push(routeId);
      }
      if (moreComplete(stop.name, match.name)) {
        if (match.name.startsWith(match.label.text)) {
          match.label = { ...match.label, text: stop.label.text };
        }
        match.name = stop.name;
      }
    } else if (out.length < POSTER_LIMITS.stops) {
      out.push({ ...stop, routeIds: [...stop.routeIds] });
    }
  }
  return out;
}

/** The poster's stops after removing a route: stops no other route serves go too. */
export function removeRouteStops(stops: readonly PosterStop[], routeId: string): PosterStop[] {
  return stops.flatMap((stop) => {
    if (!stop.routeIds.includes(routeId)) return [stop];
    const routeIds = stop.routeIds.filter((id) => id !== routeId);
    return routeIds.length > 0 ? [{ ...stop, routeIds }] : [];
  });
}
