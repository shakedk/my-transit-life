'use client';
// Step 1: pick the network (operator). Search is debounced and cancels stale requests; with an
// empty search it lists recent networks and the bundled sample networks (no key needed).
// Switching to another network removes the routes on the poster, so it asks first.

import { useEffect, useId, useRef, useState } from 'react';
import type { NetworkSummary } from '@/domain/network';
import { setNetwork } from '../actions';
import { useNetworkSearch, type AsyncState } from '../data/network-data';
import { recentNetworks, rememberNetwork } from '../persistence/prefs';
import { useEditorStore } from '../store';
import { useUiStore } from '../ui-store';
import { Badge, Button, Section, Spinner, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import styles from './steps.module.css';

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
  onPick,
}: {
  network: NetworkSummary;
  current: boolean;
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
  onPick,
  empty,
  onRetry,
}: {
  label: string;
  testId: string;
  state: AsyncState<NetworkSummary[]>;
  filter?: (n: NetworkSummary) => boolean;
  currentId: string | null;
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
              onPick={onPick}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function NetworkStep() {
  const network = useEditorStore((s) => s.poster.network);
  const routeCount = useEditorStore((s) => s.poster.routes.length);
  const update = useEditorStore((s) => s.update);
  const setStep = useUiStore((s) => s.setStep);
  const [search, setSearch] = useState('');
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState<NetworkSummary[]>([]);
  const [confirm, setConfirm] = useState<NetworkSummary | null>(null);
  const searchId = useId();
  const confirmButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirm) confirmButton.current?.focus();
  }, [confirm]);

  const results = useNetworkSearch(search, retry);
  const featured = useNetworkSearch('', retry);

  useEffect(() => {
    let cancelled = false;
    void recentNetworks().then((list) => {
      if (!cancelled) setRecent(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const choose = (next: NetworkSummary) => {
    update((p) => setNetwork(p, next));
    setConfirm(null);
    void rememberNetwork(next).then(setRecent);
    setStep('routes');
  };

  const pick = (next: NetworkSummary) => {
    const switching = network !== null && network.id !== next.id && routeCount > 0;
    if (switching) setConfirm(next);
    else choose(next);
  };

  const searching = search.trim().length > 0;
  const recentState: AsyncState<NetworkSummary[]> = { status: 'success', data: recent };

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
            <Button ref={confirmButton} size="sm" variant="primary" onClick={() => choose(confirm)}>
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
        {searching ? (
          <NetworkList
            label="Search results"
            testId="search-results"
            state={results}
            currentId={network?.id ?? null}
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
            onPick={pick}
            empty="No sample networks are available."
            onRetry={() => setRetry((n) => n + 1)}
          />
        </Section>
      ) : null}
    </>
  );
}
