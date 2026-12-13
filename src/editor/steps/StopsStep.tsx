'use client';
// Step 3: which stops and labels show. One list per route, in riding order, with a toggle for
// the stop and one for its label, rename in place, and bulk choices (all, interchanges only,
// ends only, none) for one route or for every route at once.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { PosterRoute, PosterStop } from '@/domain/poster';
import { POSTER_LIMITS } from '@/domain/poster';
import {
  applyStopPreset,
  isInterchange,
  isStopShown,
  offLineHiddenStops,
  renameLabel,
  setLabelVisible,
  setStopShown,
  showOffLineStops,
  stopsOfRoute,
  type StopPreset,
} from '../actions';
import { useEditorStore } from '../store';
import { useUiStore } from '../ui-store';
import { Button, EmptyState, Group, IconButton, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { RoutePill } from './RoutePill';
import styles from './steps.module.css';

const PRESETS: readonly { preset: StopPreset; label: string }[] = [
  { preset: 'all', label: 'All' },
  { preset: 'interchanges', label: 'Interchanges' },
  { preset: 'ends', label: 'Ends' },
  { preset: 'none', label: 'None' },
];

function PresetBar({ label, onApply }: { label: string; onApply: (preset: StopPreset) => void }) {
  return (
    <Group label={label} className={styles.presets}>
      <span className={styles.presetsLabel} aria-hidden="true">
        Show
      </span>
      {PRESETS.map(({ preset, label: text }) => (
        <button
          key={preset}
          type="button"
          className={styles.presetButton}
          onClick={() => onApply(preset)}
        >
          {text}
        </button>
      ))}
    </Group>
  );
}

function LabelEditor({ stop, onDone }: { stop: PosterStop; onDone: () => void }) {
  const update = useEditorStore((s) => s.update);
  const [draft, setDraft] = useState(stop.label.text);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  const commit = () => {
    // An emptied name brings back the default label (renameLabel).
    if (draft !== stop.label.text) update((p) => renameLabel(p, stop.id, draft));
    onDone();
  };
  return (
    <input
      ref={input}
      className={styles.renameInput}
      aria-label={`Label for ${stop.name}`}
      value={draft}
      maxLength={POSTER_LIMITS.label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') onDone();
      }}
    />
  );
}

function StopRow({
  stop,
  routes,
  routeId,
}: {
  stop: PosterStop;
  routes: readonly PosterRoute[];
  routeId: string;
}) {
  const update = useEditorStore((s) => s.update);
  const select = useEditorStore((s) => s.select);
  const selected = useEditorStore(
    (s) =>
      (s.selection?.kind === 'stop' || s.selection?.kind === 'label') && s.selection.id === stop.id,
  );
  const [renaming, setRenaming] = useState(false);
  const shown = isStopShown(stop);
  const others = routes.filter((r) => r.id !== routeId && stop.routeIds.includes(r.id));
  // The tooltip names the stop whenever its label says something else.
  const renamed = stop.label.text !== stop.name;

  return (
    <li
      className={cx(styles.stopRow, !shown && styles.stopHidden, selected && styles.rowSelected)}
      data-testid="stop-row"
    >
      <label className={styles.stopToggle} title={shown ? 'Hide this stop' : 'Show this stop'}>
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={shown}
          onChange={(e) => update((p) => setStopShown(p, stop.id, e.target.checked))}
          aria-label={`Show stop ${stop.label.text || stop.name}`}
        />
      </label>
      {renaming ? (
        <LabelEditor stop={stop} onDone={() => setRenaming(false)} />
      ) : (
        <button
          type="button"
          className={styles.stopName}
          onClick={() => select({ kind: 'label', id: stop.id })}
          onDoubleClick={() => setRenaming(true)}
          title={renamed ? `Stop: ${stop.name}` : undefined}
        >
          <span className={styles.stopLabelText}>{stop.label.text || stop.name}</span>
          {others.length > 0 ? (
            <span
              className={styles.interchange}
              title={`Also ${others.map((r) => r.shortName).join(', ')}`}
            >
              {others.slice(0, 4).map((r) => (
                <span
                  key={r.id}
                  className={styles.interchangeDot}
                  style={{ background: r.color }}
                />
              ))}
              <span className={styles.visuallyHidden}>
                , interchange with {others.map((r) => r.shortName).join(', ')}
              </span>
            </span>
          ) : null}
        </button>
      )}
      <span className={styles.stopActions}>
        <IconButton
          size="sm"
          icon="pencil"
          label={`Rename label of ${stop.name}`}
          onClick={() => setRenaming(true)}
        />
        <IconButton
          size="sm"
          icon="label"
          label={`Show label of ${stop.label.text || stop.name}`}
          pressed={stop.label.visible}
          disabled={!shown}
          onClick={() => update((p) => setLabelVisible(p, stop.id, !stop.label.visible))}
        />
      </span>
    </li>
  );
}

function RouteStops({
  route,
  routes,
  query,
  open,
  onToggle,
}: {
  route: PosterRoute;
  routes: readonly PosterRoute[];
  query: string;
  open: boolean;
  onToggle: () => void;
}) {
  const poster = useEditorStore((s) => s.poster);
  const update = useEditorStore((s) => s.update);
  const panelId = useId();
  const ordered = useMemo(() => stopsOfRoute(poster, route.id), [poster, route.id]);
  const shown = ordered.filter(isStopShown).length;
  const q = query.trim().toLocaleLowerCase();
  const visible = q
    ? ordered.filter(
        (s) =>
          s.name.toLocaleLowerCase().includes(q) || s.label.text.toLocaleLowerCase().includes(q),
      )
    : ordered;
  if (q && visible.length === 0) return null;
  const expanded = open || q.length > 0;

  return (
    <section className={styles.routeStops} aria-label={`Stops of ${route.shortName || route.name}`}>
      <div className={styles.routeStopsHead}>
        <button
          type="button"
          className={styles.disclosure}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
        >
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={16} />
          <RoutePill name={route.shortName} color={route.color} />
          <span className={styles.rowTitle}>{route.name || route.shortName}</span>
          <span className={styles.countBadge}>
            {shown}/{ordered.length}
          </span>
        </button>
      </div>
      {expanded ? (
        <div id={panelId}>
          <PresetBar
            label={`Show stops of ${route.shortName || route.name}`}
            onApply={(preset) => update((p) => applyStopPreset(p, preset, route.id))}
          />
          <ul className={styles.stopList}>
            {visible.map((stop) => (
              <StopRow key={stop.id} stop={stop} routes={routes} routeId={route.id} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export function StopsStep() {
  const routes = useEditorStore((s) => s.poster.routes);
  const stops = useEditorStore((s) => s.poster.stops);
  const update = useEditorStore((s) => s.update);
  const setStep = useUiStore((s) => s.setStep);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(routes.slice(0, 1).map((r) => r.id)),
  );
  const searchId = useId();

  if (routes.length === 0) {
    return (
      <EmptyState
        icon="route"
        title="Add a route first"
        action={
          <Button variant="primary" onClick={() => setStep('routes')}>
            Choose routes
          </Button>
        }
      >
        Each route brings its stops. Then choose which ones the poster shows.
      </EmptyState>
    );
  }

  const shown = stops.filter(isStopShown).length;
  const interchanges = stops.filter(isInterchange).length;
  const offLine = offLineHiddenStops({ stops }).length;

  return (
    <div className={styles.stopsStep}>
      <div className={styles.stopsSummary}>
        <p className={styles.muted}>
          <strong className={styles.strong}>{shown}</strong> of {stops.length} stops shown
          {interchanges > 0
            ? ` · ${interchanges} ${interchanges === 1 ? 'interchange' : 'interchanges'}`
            : ''}
        </p>
        {offLine > 0 ? (
          <div className={styles.inlineNote} data-testid="off-line-stops">
            <span>
              {offLine === 1
                ? '1 stop is off the drawn line and hidden.'
                : `${offLine} stops are off the drawn line and hidden.`}{' '}
              The poster draws each route’s longest branch.
            </span>
            <Button size="sm" onClick={() => update((p) => showOffLineStops(p))}>
              Show
            </Button>
          </div>
        ) : null}
        <PresetBar
          label="Show stops of every route"
          onApply={(preset) => update((p) => applyStopPreset(p, preset))}
        />
        <div className={styles.searchBox}>
          <Icon name="search" size={16} className={styles.searchIcon} />
          <label htmlFor={searchId} className={styles.visuallyHidden}>
            Find a stop
          </label>
          <input
            id={searchId}
            type="search"
            className={styles.searchInput}
            placeholder="Find a stop"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>
        <p className={styles.tip}>Double-click a stop to rename its label.</p>
      </div>
      {routes.map((route) => (
        <RouteStops
          key={route.id}
          route={route}
          routes={routes}
          query={query}
          open={open.has(route.id)}
          onToggle={() =>
            setOpen((current) => {
              const next = new Set(current);
              if (next.has(route.id)) next.delete(route.id);
              else next.add(route.id);
              return next;
            })
          }
        />
      ))}
    </div>
  );
}
