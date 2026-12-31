'use client';
// Step 2: pick the lines. One tab per mode in the search area (the Place step's systems, plus the
// poster's own systems). A tab loads the route lists of its systems only when it opens, each
// cut to the lines that run in the search area (the provider caches each list), and "Find a …
// line" filters them in the browser: no call per
// keystroke. Adding a line loads its shape and stops (loadPosterRoute), then adds its system
// when it is not on the poster yet (addLineSystem, at most POSTER_LIMITS.networks) and the line,
// in one undo step. "On the poster" lists every line, of every mode and system: a badge selects
// the line (its color and more are in the properties panel), its × removes it (removeRoute).

import { track } from '@/analytics/track';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { errorMessage, useRouteLists } from '@/data/hooks';
import { loadPosterRoute, type ListedRoute } from '@/data/provider';
import type { AreaSystem } from '@/domain/area';
import { MODE_ORDER, type RouteMode } from '@/domain/network';
import { POSTER_LIMITS, type Poster } from '@/domain/poster';
import {
  addLineSystem,
  addNetworkProblem,
  addRoute,
  addRouteProblem,
  removeRoute,
} from '../actions';
import { placeLabel } from '../area';
import {
  areaKey,
  currentSearchArea,
  startSearchArea,
  useEmptySystems,
  usePosterAreaSystems,
  useSearchArea,
} from '../data/area-data';
import { useNetworkProvider } from '../data/network-data';
import { filterLines, groupByMode, linesOfMode, shownSystems, systemName } from '../lines';
import { MODE_ICONS, MODE_LABELS } from '../modes';
import { autoRouteColor, listBadgeColors } from '../route-colors';
import { offLineStopIdsOf, routeTitle } from '../route-text';
import { useEditorStore } from '../store';
import { toast, useUiStore } from '../ui-store';
import { Button, EmptyState, IconButton, Section, Spinner, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { RoutePill } from './RoutePill';
import { RouteText } from './RouteText';
import styles from './steps.module.css';

/** Lines shown before "Show all". */
const FIRST_LINES = 5;

/** "Kreuzberg, Berlin · change": the step's help line. */
export function LinesHelp() {
  const area = useSearchArea();
  const setStep = useUiStore((s) => s.setStep);
  return (
    <>
      {area?.place ? placeLabel(area.place) : 'This map area'} ·{' '}
      <button type="button" className={styles.linkButton} onClick={() => setStep('place')}>
        change
      </button>
    </>
  );
}

/** The poster's systems that the area does not list, with the modes of their lines. */
function usePosterOnlySystems(listed: readonly AreaSystem[]): AreaSystem[] {
  const networks = useEditorStore((s) => s.poster.networks);
  const routes = useEditorStore((s) => s.poster.routes);
  const provider = useNetworkProvider();
  const others = networks.filter((n) => !listed.some((s) => s.id === n.id));
  // They are on the poster: their (cached) lists tell their modes.
  const lists = useRouteLists(
    others.map((n) => n.id),
    { provider },
  );
  return others.flatMap((network): AreaSystem[] => {
    const modes = new Set<RouteMode>(
      routes.filter((r) => r.networkId === network.id).map((r) => r.mode),
    );
    if (lists.status === 'success') {
      for (const route of lists.data.lists.get(network.id) ?? []) modes.add(route.mode);
    }
    const ordered = MODE_ORDER.filter((m) => modes.has(m));
    const [first, ...rest] = ordered;
    if (!first) return [];
    return [
      {
        source: network.source,
        id: network.id,
        name: network.name,
        shortName: null,
        modes: [first, ...rest],
        scope: 'local',
        place: null,
      },
    ];
  });
}

/** Mode tabs (ARIA tabs: arrow keys, Home and End move between them). */
function ModeTabs({
  modes,
  selected,
  panelId,
  tabId,
  onSelect,
}: {
  modes: readonly RouteMode[];
  selected: RouteMode;
  panelId: string;
  tabId: (mode: RouteMode) => string;
  onSelect: (mode: RouteMode) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = modes.indexOf(selected);
    const keys: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: modes.length - 1,
    };
    const target = keys[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = modes[(target + modes.length) % modes.length];
    if (!next) return;
    onSelect(next);
    list.current?.querySelector<HTMLButtonElement>(`#${CSS.escape(tabId(next))}`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label="Modes" className={styles.modeTabs}>
      {modes.map((mode) => {
        const on = mode === selected;
        return (
          <button
            key={mode}
            id={tabId(mode)}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            className={styles.modeTab}
            onClick={() => onSelect(mode)}
            onKeyDown={move}
          >
            <Icon name={MODE_ICONS[mode]} size={16} />
            {MODE_LABELS[mode]}
          </button>
        );
      })}
    </div>
  );
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "On the poster": every line, removable, each a way to its color and details. */
function OnThePoster() {
  const routes = useEditorStore((s) => s.poster.routes);
  const selection = useEditorStore((s) => s.selection);
  const update = useEditorStore((s) => s.update);
  const select = useEditorStore((s) => s.select);
  const fit = useEditorStore((s) => s.fit);
  const systems = new Set(routes.map((r) => r.networkId)).size;
  return (
    <Section
      title={`On the poster · ${count(routes.length, 'line')} · ${count(systems, 'system')}`}
    >
      {routes.length === 0 ? (
        <p className={styles.muted}>No lines yet. Add some above.</p>
      ) : (
        <ul className={styles.tray} aria-label="On the poster">
          {routes.map((route) => {
            const selected = selection?.kind === 'route' && selection.id === route.id;
            const name = route.shortName || route.name;
            return (
              <li key={route.id} className={cx(styles.trayItem, selected && styles.rowSelected)}>
                <button
                  type="button"
                  className={styles.trayMain}
                  aria-pressed={selected}
                  title={`${route.name || name}: color and details`}
                  onClick={() => select({ kind: 'route', id: route.id })}
                >
                  <RoutePill name={route.shortName} color={route.color} />
                  <span className={styles.visuallyHidden}>{route.name}</span>
                </button>
                <IconButton
                  size="sm"
                  icon="close"
                  label={`Remove ${name} from the poster`}
                  onClick={() => update((p) => removeRoute(p, route.id))}
                />
              </li>
            );
          })}
        </ul>
      )}
      {routes.length > 0 ? (
        <div className={styles.trayFoot}>
          <p className={styles.trayHint}>
            Select a line for its color. Up to {POSTER_LIMITS.routes} lines and{' '}
            {POSTER_LIMITS.networks} systems.
          </p>
          <Button size="sm" variant="ghost" icon="fit" onClick={() => fit()}>
            Fit map
          </Button>
        </div>
      ) : null}
    </Section>
  );
}

export function LinesStep() {
  const routes = useEditorStore((s) => s.poster.routes);
  const update = useEditorStore((s) => s.update);
  const setStep = useUiStore((s) => s.setStep);
  const linesMode = useUiStore((s) => s.linesMode);
  const setLinesMode = useUiStore((s) => s.setLinesMode);
  const longDistance = useUiStore((s) => s.longDistance);
  const provider = useNetworkProvider();
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const inputId = useId();
  const panelId = useId();
  const tabBase = useId();

  // The Lines step needs an area: the map as it is, when the Place step set none.
  useEffect(() => startSearchArea(true), []);
  const areaState = usePosterAreaSystems(retry);
  const searchArea = useSearchArea();
  const empty = useEmptySystems();
  const listed = useMemo(
    () => (areaState.status === 'success' ? shownSystems(areaState.data, longDistance, empty) : []),
    [areaState, longDistance, empty],
  );
  const own = usePosterOnlySystems(listed);
  const groups = useMemo(() => groupByMode([...listed, ...own]), [listed, own]);
  const modes = groups.map((g) => g.mode);
  const mode = linesMode && modes.includes(linesMode) ? linesMode : modes[0];
  const tabSystems = groups.find((g) => g.mode === mode)?.systems ?? [];
  // Only the lines that run in the search area: a national operator (Egged, Kavim) runs
  // thousands across the country.
  const lists = useRouteLists(
    tabSystems.map((s) => s.id),
    { provider, retry, area: searchArea?.bbox ?? null },
  );
  const lines = useMemo(
    () =>
      mode && lists.status === 'success' ? linesOfMode([...lists.data.lists.values()], mode) : [],
    [lists, mode],
  );
  const results = useMemo(() => filterLines(lines, query), [lines, query]);
  // Data gaps: a mode with no lines in the area, and lists that failed.
  useEffect(() => {
    if (lists.status === 'success' && mode && lines.length === 0) {
      track({ name: 'lines_empty', props: { mode } });
    }
    if (lists.status === 'error')
      track({ name: 'data_error', props: { source: 'routes', code: 'error' } });
  }, [lists, lines, mode]);
  useEffect(() => {
    if (areaState.status === 'error')
      track({ name: 'data_error', props: { source: 'area', code: 'error' } });
  }, [areaState]);
  // Systems with no lines in the area: remembered, so both steps hide them (no extra call).
  useEffect(() => {
    if (lists.status !== 'success' || !searchArea?.bbox) return;
    const none = [...lists.data.lists].filter(([, list]) => list.length === 0).map(([id]) => id);
    if (none.length > 0) useUiStore.getState().noteEmptySystems(areaKey(searchArea.bbox), none);
  }, [lists, searchArea]);

  if (!mode) {
    if (areaState.status === 'loading' || areaState.status === 'idle') {
      return (
        <div className={styles.skeletons} aria-busy="true" style={{ padding: '1rem 1.125rem' }}>
          <span />
          <span />
          <span />
        </div>
      );
    }
    return (
      <EmptyState
        icon="pin"
        title={areaState.status === 'error' ? 'No transit data' : 'No lines here'}
        action={
          <Button variant="primary" onClick={() => setStep('place')}>
            Choose a place
          </Button>
        }
      >
        {areaState.status === 'error'
          ? areaState.error
          : 'No transit data for this area. Try a bigger area or another place.'}
      </EmptyState>
    );
  }

  const label = MODE_LABELS[mode];
  const systemOf = new Map(tabSystems.map((s) => [s.id, s]));
  const onPoster = new Map(routes.map((r) => [r.id, r]));
  const visible = showAll ? results : results.slice(0, FIRST_LINES);
  const example = lines[1]?.shortName || lines[0]?.shortName || 'U2';
  const failed =
    lists.status === 'success'
      ? lists.data.failed.map((id) => systemOf.get(id)).filter((s) => s !== undefined)
      : [];

  const setBusy = (id: string, busy: boolean) =>
    setPending((current) => {
      const next = new Set(current);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });

  const add = async (route: ListedRoute) => {
    setProblem(null);
    const start = useEditorStore.getState().poster;
    const hasSystem = (p: Pick<Poster, 'networks'>) =>
      p.networks.some((n) => n.id === route.networkId);
    if (!hasSystem(start)) {
      const limit = addNetworkProblem(start, { id: route.networkId });
      if (limit) {
        setProblem(limit);
        return;
      }
    }
    setBusy(route.id, true);
    try {
      const taken = start.routes.map((r) => r.color);
      const [loaded, system] = await Promise.all([
        loadPosterRoute(route, autoRouteColor(route, taken), { provider }),
        // The full credit the data's license asks for (area lists carry none).
        hasSystem(start) ? null : provider.getNetwork(route.networkId),
      ]);
      const placeName = currentSearchArea()?.place?.name ?? null;
      const { autoFit } = useEditorStore.getState();
      const outcome: { refused: string | null } = { refused: null };
      update((p) => {
        let withSystem = p;
        if (!hasSystem(p)) {
          if (!system) return p; // its system left while it loaded: add it again
          withSystem = addLineSystem(p, system, placeName);
          if (withSystem === p) {
            outcome.refused = addNetworkProblem(p, system);
            return p;
          }
        }
        // Pick the color again: other lines may have come while this one loaded.
        const color = autoRouteColor(
          route,
          p.routes.map((r) => r.color),
        );
        const colored = { ...loaded.route, color };
        outcome.refused = addRouteProblem(withSystem, colored, loaded.stops);
        if (outcome.refused) return p;
        // Stops off the drawn line (a branch the poster leaves out) start hidden, with a note.
        const next = addRoute(withSystem, colored, loaded.stops, offLineStopIdsOf(loaded));
        // A map framed by hand (a picked place, a pan) stays where it is.
        return autoFit ? next : { ...next, view: p.view };
      });
      if (outcome.refused) setProblem(outcome.refused);
    } catch (error) {
      toast(`${route.shortName || 'The line'} could not be added. ${errorMessage(error)}`, 'error');
    } finally {
      setBusy(route.id, false);
    }
  };

  const toggle = (route: ListedRoute) => {
    if (onPoster.has(route.id)) {
      setProblem(null);
      update((p) => removeRoute(p, route.id));
    } else void add(route);
  };

  const selectMode = (next: RouteMode) => {
    setLinesMode(next);
    setQuery('');
    setShowAll(false);
  };

  return (
    <>
      <div className={styles.tabsBlock}>
        <ModeTabs
          modes={modes}
          selected={mode}
          panelId={panelId}
          tabId={(m) => `${tabBase}-${m}`}
          onSelect={selectMode}
        />
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={`${tabBase}-${mode}`}>
        <Section title={`Find a ${label.toLowerCase()} line`}>
          <div className={styles.searchBox}>
            <Icon name="search" size={16} className={styles.searchIcon} />
            <label htmlFor={inputId} className={styles.visuallyHidden}>
              Find a {label.toLowerCase()} line
            </label>
            <input
              id={inputId}
              type="search"
              className={styles.searchInput}
              placeholder={`Line number, e.g. ${example}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          {problem ? (
            <div className={styles.inlineError} role="alert" data-testid="lines-problem">
              <Icon name="alert" size={16} />
              <span>{problem}</span>
            </div>
          ) : null}
          <div aria-busy={lists.status === 'loading'} data-state={lists.status}>
            {lists.status === 'loading' ? (
              <div className={styles.skeletons} aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            ) : null}
            {lists.status === 'error' ? (
              <div className={styles.inlineError} role="alert">
                <Icon name="alert" size={16} />
                <span>{lists.error}</span>
                <Button size="sm" variant="ghost" onClick={() => setRetry((n) => n + 1)}>
                  Try again
                </Button>
              </div>
            ) : null}
            {failed.length > 0 ? (
              <p className={styles.sampleNote}>
                <Icon name="info" size={14} />
                <span>
                  The lines of {failed.map(systemName).join(', ')} could not be loaded.{' '}
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => setRetry((n) => n + 1)}
                  >
                    Try again
                  </button>
                </span>
              </p>
            ) : null}
            {lists.status === 'success' && results.length === 0 ? (
              <p className={styles.muted}>
                {lines.length === 0
                  ? `No ${label.toLowerCase()} lines here.`
                  : `No ${label.toLowerCase()} line matches “${query.trim()}”.`}
              </p>
            ) : null}
            {visible.length > 0 ? (
              <ul className={styles.list} aria-label={`${label} lines`}>
                {visible.map((route) => {
                  const added = onPoster.has(route.id);
                  const busy = pending.has(route.id);
                  // The color it has on the poster, or the feed's: never a guess.
                  const badge = listBadgeColors(route, onPoster.get(route.id));
                  const system = systemOf.get(route.networkId);
                  const name = route.shortName || routeTitle(route);
                  return (
                    <li key={`${route.networkId} ${route.id}`} className={styles.lineRow}>
                      <RoutePill
                        name={route.shortName}
                        color={badge?.background ?? null}
                        text={badge?.text}
                      />
                      <RouteText route={route} system={system ? systemName(system) : undefined} />
                      {busy ? <Spinner label={`Adding ${name}`} /> : null}
                      <button
                        type="button"
                        className={cx(styles.addButton, added && styles.addButtonOn)}
                        aria-pressed={added}
                        aria-label={`Add ${name}`}
                        disabled={busy}
                        onClick={() => toggle(route)}
                      >
                        <Icon name={added ? 'check' : 'plus'} size={14} />
                        {added ? 'Added' : 'Add'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {lists.status === 'success' && !showAll && lines.length > visible.length ? (
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => {
                  setQuery('');
                  setShowAll(true);
                }}
              >
                Show all {lines.length} {label.toLowerCase()} lines
              </button>
            ) : null}
          </div>
        </Section>
      </div>
      <OnThePoster />
    </>
  );
}
