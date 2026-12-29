'use client';
// Step 1: pick the network (operator). The data layer's useNetworks debounces the search and
// cancels stale requests; with an empty search it lists recent networks and the bundled sample
// networks (no key needed), and its `notice` says when live data is off. A picked network is
// loaded with getNetwork first, for the full credit its data's license asks for. Switching to
// another network removes the routes on the poster, so it asks first. The poster's text follows
// the network unless the user wrote their own (setNetwork), and the map moves to the network's
// city as soon as one of its lines' stops has loaded (frameNetwork).

import { useEffect, useId, useRef, useState } from 'react';
import { errorMessage, useNetworks, type AsyncState } from '@/data/hooks';
import type { AppNetworkProvider } from '@/data/provider';
import type { LonLat } from '@/domain/geo';
import type { NetworkSummary, RouteMode, RouteSummary } from '@/domain/network';
import { currentNetwork } from '@/domain/poster';
import { frameNetwork, setNetwork } from '../actions';
import { useNetworkProvider } from '../data/network-data';
import { recentNetworks, rememberNetwork } from '../persistence/prefs';
import { useEditorStore } from '../store';
import { toast, useUiStore } from '../ui-store';
import { Badge, Button, Section, Spinner, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import styles from './steps.module.css';

/** Modes that best show where a network's city is, most central first. */
const CENTRAL_MODES: readonly RouteMode[] = ['subway', 'tram', 'rail', 'monorail', 'bus'];

/** A route near the middle of the network: its first metro (else tram, rail…) line. */
function centralRoute(routes: readonly RouteSummary[]): RouteSummary | undefined {
  for (const mode of CENTRAL_MODES) {
    const found = routes.find((r) => r.mode === mode);
    if (found) return found;
  }
  return routes[0];
}

/** Where a network runs: the stops of one of its central lines (the provider caches both lists). */
async function networkPlaces(provider: AppNetworkProvider, networkId: string): Promise<LonLat[]> {
  const route = centralRoute(await provider.listRoutes(networkId));
  if (!route) return [];
  const stops = await provider.listStops(route.id);
  return stops.map((s) => s.position);
}

function SourceBadge({ network }: { network: Pick<NetworkSummary, 'source'> }) {
  return network.source === 'sample' ? (
    <Badge tone="sample">Sample data</Badge>
  ) : (
    <Badge tone="live">Live</Badge>
  );
}

function NetworkRow({
  network,
  current,
  opening,
  onPick,
}: {
  network: NetworkSummary;
  current: boolean;
  opening: boolean;
  onPick: (network: NetworkSummary) => void;
}) {
  const detail = [network.shortName, network.place].filter(Boolean).join(' · ');
  return (
    <li>
      <button
        type="button"
        className={cx(styles.networkRow, current && styles.networkRowCurrent)}
        onClick={() => onPick(network)}
        aria-current={current || undefined}
      >
        <span className={styles.networkAvatar} aria-hidden="true">
          {(network.shortName ?? network.name).slice(0, 3)}
        </span>
        <span className={styles.networkText}>
          <span className={styles.networkTitle}>{network.name}</span>
          {detail ? <span className={styles.networkDetail}>{detail}</span> : null}
        </span>
        <SourceBadge network={network} />
        {opening ? <Spinner label={`Opening ${network.name}`} /> : null}
        {current ? <Icon name="check" size={16} className={styles.checkIcon} /> : null}
      </button>
    </li>
  );
}

function NetworkList({
  label,
  testId,
  state,
  filter,
  currentId,
  openingId,
  onPick,
  empty,
  onRetry,
}: {
  label: string;
  testId: string;
  state: AsyncState<NetworkSummary[]>;
  filter?: (n: NetworkSummary) => boolean;
  currentId: string | null;
  openingId: string | null;
  onPick: (network: NetworkSummary) => void;
  empty: string;
  onRetry?: () => void;
}) {
  const busy = state.status === 'loading';
  const list = state.status === 'success' ? state.data.filter(filter ?? (() => true)) : [];
  return (
    <div aria-busy={busy} data-state={state.status} data-testid={testId}>
      {state.status === 'loading' ? (
        <div className={styles.skeletons} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : null}
      {state.status === 'error' ? (
        <div className={styles.inlineError} role="alert">
          <Icon name="alert" size={16} />
          <span>{state.error}</span>
          {onRetry ? (
            <Button size="sm" variant="ghost" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}
      {state.status === 'success' && list.length === 0 ? (
        <p className={styles.muted}>{empty}</p>
      ) : null}
      {list.length > 0 ? (
        <ul className={styles.list} aria-label={label}>
          {list.map((network) => (
            <NetworkRow
              key={`${network.source}:${network.id}`}
              network={network}
              current={network.id === currentId}
              opening={network.id === openingId}
              onPick={onPick}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function NetworkStep() {
  const network = useEditorStore((s) => currentNetwork(s.poster));
  const routeCount = useEditorStore((s) => s.poster.routes.length);
  const update = useEditorStore((s) => s.update);
  const setStep = useUiStore((s) => s.setStep);
  const [search, setSearch] = useState('');
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState<NetworkSummary[]>([]);
  const [confirm, setConfirm] = useState<NetworkSummary | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const openRequest = useRef<AbortController | null>(null);
  const searchId = useId();
  const confirmButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirm) confirmButton.current?.focus();
  }, [confirm]);

  const provider = useNetworkProvider();
  const results = useNetworks(search, { provider, retry });
  const featured = useNetworks('', { provider, retry });

  useEffect(() => {
    let cancelled = false;
    void recentNetworks().then((list) => {
      if (!cancelled) setRecent(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** The poster's current network as a summary (its place names the city in the title). */
  const currentSummary = async (signal: AbortSignal): Promise<NetworkSummary | null> => {
    if (!network) return null;
    const mine = (n: NetworkSummary) => n.id === network.id && n.source === network.source;
    return (
      recent.find(mine) ??
      (await provider.getNetwork(network.id, { signal }).catch(() => null)) ??
      null
    );
  };

  /** Moves the map to the network's city once a line's stops are in, if nothing else moved it. */
  const frame = (picked: NetworkSummary) => {
    const before = useEditorStore.getState().poster.view;
    void networkPlaces(provider, picked.id)
      .then((places) => {
        const { poster, amend } = useEditorStore.getState();
        if (currentNetwork(poster)?.id !== picked.id || poster.view !== before) return;
        // Part of picking the network: no undo step of its own.
        amend((p) => frameNetwork(p, places));
      })
      .catch(() => {
        // Not framing the city is harmless: the first route frames the map anyway.
      });
  };

  const choose = async (next: NetworkSummary) => {
    setConfirm(null);
    openRequest.current?.abort();
    const request = new AbortController();
    openRequest.current = request;
    setOpening(next.id);
    try {
      // Search results carry a generic credit: the poster gets the network's full one.
      const [full, previous] = await Promise.all([
        provider.getNetwork(next.id, { signal: request.signal }),
        currentSummary(request.signal),
      ]);
      if (request.signal.aborted) return;
      update((p) => setNetwork(p, full, previous));
      frame(full);
      void rememberNetwork(full).then(setRecent);
      setStep('routes');
    } catch (error) {
      if (!request.signal.aborted) {
        toast(`${next.name} could not be opened. ${errorMessage(error)}`, 'error');
      }
    } finally {
      if (openRequest.current === request) {
        openRequest.current = null;
        setOpening(null);
      }
    }
  };

  const pick = (next: NetworkSummary) => {
    const switching = network !== null && network.id !== next.id && routeCount > 0;
    if (switching) setConfirm(next);
    else void choose(next);
  };

  const searching = search.trim().length > 0;
  const recentState: AsyncState<NetworkSummary[]> = { status: 'success', data: recent };
  const listed = searching ? results : featured;
  const notice = listed.status === 'success' ? listed.notice : undefined;

  return (
    <>
      {network ? (
        <Section title="Current network">
          <div className={styles.currentNetwork}>
            <div className={styles.currentHead}>
              <span className={styles.networkTitle}>{network.name}</span>
              <SourceBadge network={network} />
            </div>
            {network.source === 'sample' ? (
              <p className={styles.sampleNote}>
                <Icon name="info" size={14} />
                <span>
                  A bundled sample, trimmed to a few routes. It works offline; search for the live
                  network to get every route.
                </span>
              </p>
            ) : null}
            {network.attribution ? (
              <p className={styles.attribution}>{network.attribution}</p>
            ) : null}
          </div>
        </Section>
      ) : null}

      {confirm ? (
        <div className={styles.confirm} role="alertdialog" aria-labelledby={`${searchId}-confirm`}>
          <p id={`${searchId}-confirm`}>
            Switch to <strong>{confirm.name}</strong>? This removes the {routeCount}{' '}
            {routeCount === 1 ? 'route' : 'routes'} on your poster. You can undo it.
          </p>
          <div className={styles.confirmActions}>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              ref={confirmButton}
              size="sm"
              variant="primary"
              onClick={() => void choose(confirm)}
            >
              Switch network
            </Button>
          </div>
        </div>
      ) : null}

      <Section title="Find a network">
        <div className={styles.searchBox}>
          <Icon name="search" size={16} className={styles.searchIcon} />
          <label htmlFor={searchId} className={styles.visuallyHidden}>
            Search networks
          </label>
          <input
            id={searchId}
            type="search"
            className={styles.searchInput}
            placeholder="Search operators: BVG, MTA, TfL…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          {results.status === 'loading' && searching ? <Spinner label="Searching" /> : null}
        </div>
        {notice ? (
          <p className={styles.sampleNote} data-testid="network-notice">
            <Icon name="info" size={14} />
            <span>{notice}</span>
          </p>
        ) : null}
        {searching ? (
          <NetworkList
            label="Search results"
            testId="search-results"
            state={results}
            currentId={network?.id ?? null}
            openingId={opening}
            onPick={pick}
            empty={`No networks match “${search.trim()}”.`}
            onRetry={() => setRetry((n) => n + 1)}
          />
        ) : null}
      </Section>

      {!searching && recent.length > 0 ? (
        <Section title="Recent">
          <NetworkList
            label="Recent networks"
            testId="recent-networks"
            state={recentState}
            currentId={network?.id ?? null}
            openingId={opening}
            onPick={pick}
            empty=""
          />
        </Section>
      ) : null}

      {!searching ? (
        <Section
          title="Sample networks"
          description="Bundled with the app: no account or key needed, and they work offline."
        >
          <NetworkList
            label="Sample networks"
            testId="sample-networks"
            state={featured}
            filter={(n) => n.source === 'sample'}
            currentId={network?.id ?? null}
            openingId={opening}
            onPick={pick}
            empty="No sample networks are available."
            onRetry={() => setRetry((n) => n + 1)}
          />
        </Section>
      ) : null}
    </>
  );
}
