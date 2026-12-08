'use client';
// Step 2: choose the routes on the poster. The network's routes (useRoutes) in a filterable list
// with type chips; ticking a route loads its shape and stops (loadPosterRoute) and adds them (one
// undo step). The routes already on the poster are listed on top, even when the network list is
// unavailable (offline, or an imported poster).

import { useId, useMemo, useState } from 'react';
import { errorMessage, useRoutes } from '@/data/hooks';
import { pickRouteColor, routeBadgeColors } from '@/data/palette';
import { loadPosterRoute } from '@/data/provider';
import type { RouteMode, RouteSummary } from '@/domain/network';
import { POSTER_LIMITS } from '@/domain/poster';
import { addRoute, addRouteProblem, removeRoute } from '../actions';
import { useNetworkProvider } from '../data/network-data';
import { MODE_LABELS, MODE_ORDER } from '../modes';
import { useEditorStore } from '../store';
import { toast, useUiStore } from '../ui-store';
import { Button, EmptyState, Group, IconButton, Section, Spinner, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { RoutePill } from './RoutePill';
import styles from './steps.module.css';

const PAGE = 150;

function matches(route: RouteSummary, query: string): boolean {
  if (!query) return true;
  const q = query.toLocaleLowerCase();
  return (
    route.shortName.toLocaleLowerCase().includes(q) ||
    route.longName.toLocaleLowerCase().includes(q)
  );
}

function OnPoster() {
  const routes = useEditorStore((s) => s.poster.routes);
  const stops = useEditorStore((s) => s.poster.stops);
  const selection = useEditorStore((s) => s.selection);
  const update = useEditorStore((s) => s.update);
  const select = useEditorStore((s) => s.select);
  const fit = useEditorStore((s) => s.fit);
  if (routes.length === 0) return null;
  return (
    <Section
      title={`On this poster · ${routes.length}/${POSTER_LIMITS.routes}`}
      actions={
        <Button size="sm" variant="ghost" icon="fit" onClick={() => fit()}>
          Fit map
        </Button>
      }
    >
      <ul className={styles.list} aria-label="Routes on this poster">
        {routes.map((route) => {
          const count = stops.filter((s) => s.routeIds.includes(route.id)).length;
          const selected = selection?.kind === 'route' && selection.id === route.id;
          return (
            <li key={route.id} className={cx(styles.posterRoute, selected && styles.rowSelected)}>
              <button
                type="button"
                className={styles.posterRouteMain}
                onClick={() => select({ kind: 'route', id: route.id })}
                aria-pressed={selected}
              >
                <span
                  className={styles.swatch}
                  style={{ background: route.color }}
                  aria-hidden="true"
                />
                <RoutePill name={route.shortName} color={route.color} />
                <span className={styles.rowText}>
                  <span className={styles.rowTitle}>
                    {route.name || `${MODE_LABELS[route.mode]} ${route.shortName}`}
                  </span>
                  <span className={styles.rowDetail}>
                    {route.name ? `${MODE_LABELS[route.mode]} · ` : ''}
                    {count} {count === 1 ? 'stop' : 'stops'}
                  </span>
                </span>
              </button>
              <IconButton
                size="sm"
                icon="close"
                tone="danger"
                label={`Remove ${route.shortName || route.name} from the poster`}
                onClick={() => update((p) => removeRoute(p, route.id))}
              />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function RoutesStep() {
  const network = useEditorStore((s) => s.poster.network);
  const routes = useEditorStore((s) => s.poster.routes);
  const update = useEditorStore((s) => s.update);
  const setStep = useUiStore((s) => s.setStep);
  const provider = useNetworkProvider();
  const [retry, setRetry] = useState(0);
  const state = useRoutes(network?.id ?? null, { provider, retry });
  const [query, setQuery] = useState('');
  const [modes, setModes] = useState<ReadonlySet<RouteMode>>(new Set());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const filterId = useId();

  const all = useMemo(() => (state.status === 'success' ? state.data : []), [state]);
  // A route's place in the network's list picks its badge color when the feed has none.
  const listIndex = useMemo(() => new Map(all.map((route, i) => [route.id, i])), [all]);
  const counts = useMemo(() => {
    const map = new Map<RouteMode, number>();
    for (const route of all) map.set(route.mode, (map.get(route.mode) ?? 0) + 1);
    return MODE_ORDER.filter((m) => map.has(m)).map((mode) => ({
      mode,
      count: map.get(mode) ?? 0,
    }));
  }, [all]);
  const visible = useMemo(
    () => all.filter((r) => (modes.size === 0 || modes.has(r.mode)) && matches(r, query.trim())),
    [all, modes, query],
  );

  if (!network) {
    return (
      <EmptyState
        icon="network"
        title="Pick a network first"
        action={
          <Button variant="primary" onClick={() => setStep('network')}>
            Choose a network
          </Button>
        }
      >
        Routes come from the network you choose in step 1.
      </EmptyState>
    );
  }

  const onPoster = new Set(routes.map((r) => r.id));

  const setBusy = (id: string, busy: boolean) =>
    setPending((current) => {
      const next = new Set(current);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggle = async (route: RouteSummary, checked: boolean) => {
    if (!checked) {
      update((p) => removeRoute(p, route.id));
      return;
    }
    setBusy(route.id, true);
    // Loading goes on when the user moves to another step, but stops if they switch networks.
    const controller = new AbortController();
    const stopIfSwitched = useEditorStore.subscribe((s) => {
      if (s.poster.network?.id !== route.networkId) controller.abort();
    });
    try {
      const taken = useEditorStore.getState().poster.routes.map((r) => r.color);
      const loaded = await loadPosterRoute(route, pickRouteColor(route, taken), {
        provider,
        signal: controller.signal,
      });
      const current = useEditorStore.getState().poster;
      if (controller.signal.aborted || current.network?.id !== route.networkId) return;
      // Pick the color again: other routes may have been added while this one loaded.
      const color = pickRouteColor(
        route,
        current.routes.map((r) => r.color),
      );
      const colored = { ...loaded.route, color };
      const problem = addRouteProblem(current, colored, loaded.stops);
      if (problem) toast(problem, 'error');
      else update((p) => addRoute(p, colored, loaded.stops));
    } catch (error) {
      if (controller.signal.aborted) return;
      toast(
        `${route.shortName || 'The route'} could not be added. ${errorMessage(error)}`,
        'error',
      );
    } finally {
      stopIfSwitched();
      setBusy(route.id, false);
    }
  };

  const toggleMode = (mode: RouteMode) =>
    setModes((current) => {
      const next = new Set(current);
      if (next.has(mode)) next.delete(mode);
      else next.add(mode);
      return next;
    });

  return (
    <>
      <OnPoster />
      <Section title={`Routes of ${network.name}`}>
        <div className={styles.searchBox}>
          <Icon name="search" size={16} className={styles.searchIcon} />
          <label htmlFor={filterId} className={styles.visuallyHidden}>
            Filter routes
          </label>
          <input
            id={filterId}
            type="search"
            className={styles.searchInput}
            placeholder="Filter by name or number"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            autoComplete="off"
          />
        </div>
        {counts.length > 1 ? (
          <Group label="Filter by type" className={styles.chips}>
            {counts.map(({ mode, count }) => (
              <button
                key={mode}
                type="button"
                className={styles.chip}
                aria-pressed={modes.has(mode)}
                onClick={() => toggleMode(mode)}
              >
                {MODE_LABELS[mode]}
                <span className={styles.chipCount}>{count}</span>
              </button>
            ))}
          </Group>
        ) : null}

        <div aria-busy={state.status === 'loading'} data-state={state.status}>
          {state.status === 'loading' ? (
            <div className={styles.skeletons} aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
          ) : null}
          {state.status === 'error' ? (
            <div className={styles.inlineError} role="alert">
              <Icon name="alert" size={16} />
              <span>{state.error}</span>
              <Button size="sm" variant="ghost" onClick={() => setRetry((n) => n + 1)}>
                Try again
              </Button>
            </div>
          ) : null}
          {state.status === 'success' && visible.length === 0 ? (
            <p className={styles.muted}>
              {all.length === 0 ? 'This network has no routes to show.' : 'No routes match.'}
            </p>
          ) : null}
          {visible.length > 0 ? (
            <ul className={styles.list} aria-label={`Routes of ${network.name}`}>
              {visible.slice(0, limit).map((route) => {
                const checked = onPoster.has(route.id);
                const busy = pending.has(route.id);
                const badge = routeBadgeColors(route, listIndex.get(route.id) ?? 0);
                return (
                  <li key={route.id}>
                    <label className={cx(styles.routeRow, checked && styles.routeRowOn)}>
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked={checked}
                        disabled={busy}
                        onChange={(e) => void toggle(route, e.target.checked)}
                      />
                      <span
                        className={cx(styles.swatch, !route.color && styles.swatchAuto)}
                        style={route.color ? { background: route.color } : undefined}
                        title={
                          route.color ? route.color : 'No color in the feed: one will be picked'
                        }
                        aria-hidden="true"
                      />
                      <RoutePill
                        name={route.shortName}
                        color={badge.background}
                        text={badge.text}
                      />
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>
                          {route.longName || `${MODE_LABELS[route.mode]} ${route.shortName}`}
                        </span>
                        {route.longName ? (
                          <span className={styles.rowDetail}>{MODE_LABELS[route.mode]}</span>
                        ) : null}
                      </span>
                      {busy ? <Spinner label={`Adding ${route.shortName}`} /> : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {visible.length > limit ? (
            <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
              Show {Math.min(PAGE, visible.length - limit)} more of {visible.length - limit}
            </Button>
          ) : null}
        </div>
      </Section>
    </>
  );
}
