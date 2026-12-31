// The Place and Lines steps' lists, as pure functions: the area's systems grouped by mode, the
// long-distance systems folded away, and a mode's lines sorted and filtered in the browser.

import type { AreaSystem } from '@/domain/area';
import { MODE_ORDER, type RouteMode, type RouteSummary } from '@/domain/network';
import { routeMatches } from './route-text';

/** A mode and the systems that run it. */
export interface ModeGroup {
  mode: RouteMode;
  systems: AreaSystem[];
}

/** A system's name for short lists: "BVG", else its full name. */
export function systemName(system: Pick<AreaSystem, 'name' | 'shortName'>): string {
  return system.shortName?.trim() || system.name;
}

/** The long-distance systems (folded under "Long distance"), in their list order. */
export function longDistanceSystems(systems: readonly AreaSystem[]): AreaSystem[] {
  return systems.filter((s) => s.scope === 'long-distance');
}

/**
 * The systems the lists show: local and regional ones, plus the long-distance ones when
 * `withLongDistance` (the user opened "Long distance"). The list order stays.
 */
export function shownSystems(
  systems: readonly AreaSystem[],
  withLongDistance: boolean,
  /** Systems known to have no lines in the area: hidden. */
  empty: ReadonlySet<string> = new Set(),
): AreaSystem[] {
  return systems.filter(
    (s) => !empty.has(s.id) && (withLongDistance || s.scope !== 'long-distance'),
  );
}

/** The systems grouped by mode, modes in display order (MODE_ORDER), each system once per mode. */
export function groupByMode(systems: readonly AreaSystem[]): ModeGroup[] {
  const groups = new Map<RouteMode, AreaSystem[]>();
  for (const system of systems) {
    for (const mode of system.modes) {
      const list = groups.get(mode) ?? [];
      if (!list.some((s) => s.id === system.id)) list.push(system);
      groups.set(mode, list);
    }
  }
  return MODE_ORDER.filter((mode) => groups.has(mode)).map((mode) => ({
    mode,
    systems: groups.get(mode) ?? [],
  }));
}

/** "Flixbus, ÖBB, DB Fernverkehr, +6": the first `shown` names, then how many more. */
export function foldedNames(systems: readonly AreaSystem[], shown = 3): string {
  const names = systems.slice(0, shown).map(systemName);
  const more = systems.length - names.length;
  return more > 0 ? `${names.join(', ')}, +${more}` : names.join(', ');
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Natural order of line names: U1, U2, … U10; names without a number by letter. */
export function compareLineNames(a: string, b: string): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0; // nameless lines last
  return collator.compare(a, b);
}

/** Lines sorted by name (naturally), then by long name. */
export function sortLines<T extends Pick<RouteSummary, 'shortName' | 'longName'>>(
  routes: readonly T[],
): T[] {
  return routes.toSorted(
    (a, b) =>
      compareLineNames(a.shortName, b.shortName) || collator.compare(a.longName, b.longName),
  );
}

/** The lines of `mode` from several systems' lists, each once, sorted naturally. */
export function linesOfMode<T extends RouteSummary>(
  lists: readonly (readonly T[])[],
  mode: RouteMode,
): T[] {
  const seen = new Set<string>();
  const lines: T[] = [];
  for (const list of lists) {
    for (const route of list) {
      const key = `${route.networkId} ${route.id}`;
      if (route.mode !== mode || seen.has(key)) continue;
      seen.add(key);
      lines.push(route);
    }
  }
  return sortLines(lines);
}

/**
 * The lines that match `query`, best first: the exact line number, then numbers that start with
 * it, then lines whose names contain it (routeMatches). Each group keeps the natural order. An
 * empty query matches every line.
 */
export function filterLines<T extends RouteSummary>(lines: readonly T[], query: string): T[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [...lines];
  const rank = (route: T): number => {
    const name = route.shortName.toLocaleLowerCase();
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    return routeMatches(route, q) ? 2 : 3;
  };
  return lines
    .map((route, index) => ({ route, index, rank: rank(route) }))
    .filter((r) => r.rank < 3)
    .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
    .map((r) => r.route);
}
