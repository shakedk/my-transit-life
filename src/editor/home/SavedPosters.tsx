'use client';
// "My posters" on the home page: every poster saved in this browser (IndexedDB), newest first,
// with open, duplicate and delete. Unreadable records are listed too, so they can be removed.

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { storageErrorMessage } from '../persistence/db';
import {
  cleanUpAssets,
  deletePoster,
  duplicatePoster,
  listPosters,
  type SavedPoster,
} from '../persistence/posters';
import { Button, EmptyState, Group, IconButton, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { PosterThumbnail } from './PosterThumbnail';
import styles from './home.module.css';

type ListState =
  | { status: 'loading' }
  | { status: 'ready'; rows: SavedPoster[] }
  | { status: 'error'; error: string };

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

function edited(iso: string, now = Date.now()): string {
  const seconds = (Date.parse(iso) - now) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size)
      return `Edited ${relative.format(Math.round(seconds / size), unit)}`;
  }
  return 'Edited just now';
}

function PosterCard({
  row,
  onDuplicate,
  onDelete,
}: {
  row: Extract<SavedPoster, { ok: true }>;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) confirmButton.current?.focus();
  }, [confirming]);
  const { poster } = row;
  const href = `/editor?id=${encodeURIComponent(poster.id)}`;
  const routes = poster.routes.length;
  return (
    <li className={styles.card}>
      <Link href={href} className={styles.thumbLink} tabIndex={-1} aria-hidden="true">
        <span className={styles.thumb}>
          <PosterThumbnail poster={poster} />
        </span>
      </Link>
      <div className={styles.cardBody}>
        <div className={styles.cardText}>
          <h3 className={styles.cardTitle}>
            <Link href={href} className={styles.cardLink}>
              {poster.name || 'Untitled poster'}
            </Link>
          </h3>
          <p className={styles.cardMeta}>
            {poster.layout.paper} · {routes} {routes === 1 ? 'route' : 'routes'}
            {poster.networks.length > 0
              ? ` · ${poster.networks.map((n) => n.name).join(', ')}`
              : ''}
          </p>
          <p className={styles.cardMeta}>{edited(poster.updatedAt)}</p>
        </div>
        {confirming ? (
          <Group label={`Delete ${poster.name}?`} className={styles.confirm}>
            <span>Delete this poster?</span>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              ref={confirmButton}
              size="sm"
              variant="danger"
              onClick={() => onDelete(poster.id)}
            >
              Delete
            </Button>
          </Group>
        ) : (
          <div className={styles.cardActions}>
            <IconButton
              size="sm"
              icon="copy"
              label={`Duplicate ${poster.name}`}
              onClick={() => onDuplicate(poster.id)}
            />
            <IconButton
              size="sm"
              icon="trash"
              tone="danger"
              label={`Delete ${poster.name}`}
              onClick={() => setConfirming(true)}
            />
          </div>
        )}
      </div>
    </li>
  );
}

export function SavedPosters() {
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState({ status: 'ready', rows: await listPosters() });
    } catch (error) {
      setState({ status: 'error', error: storageErrorMessage(error) });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    listPosters().then(
      (rows) => {
        if (!cancelled) setState({ status: 'ready', rows });
      },
      (error: unknown) => {
        if (!cancelled) setState({ status: 'error', error: storageErrorMessage(error) });
      },
    );
    // Tidy up uploaded images no poster uses any more (after a grace period).
    void cleanUpAssets().catch(() => 0);
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (task: () => Promise<unknown>, done: string) => {
    try {
      await task();
      setMessage(done);
      await refresh();
    } catch (error) {
      setMessage(storageErrorMessage(error));
    }
  };

  const rows = state.status === 'ready' ? state.rows : [];
  const good = rows.filter((r): r is Extract<SavedPoster, { ok: true }> => r.ok);
  const broken = rows.filter((r): r is Extract<SavedPoster, { ok: false }> => !r.ok);

  return (
    <section className={styles.saved} aria-labelledby="my-posters" id="my-posters-section">
      <div className={styles.savedHead}>
        <h2 id="my-posters" className={styles.savedTitle}>
          My posters
        </h2>
        {good.length > 0 ? (
          <span className={styles.savedCount}>{good.length} saved in this browser</span>
        ) : null}
      </div>
      <output className={styles.visuallyHidden}>{message ?? ''}</output>
      {state.status === 'loading' ? (
        <ul className={styles.grid} aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className={cx(styles.card, styles.cardSkeleton)} />
          ))}
        </ul>
      ) : null}
      {state.status === 'error' ? (
        <p className={styles.error} role="alert">
          <Icon name="alert" size={16} /> {state.error}
        </p>
      ) : null}
      {state.status === 'ready' && rows.length === 0 ? (
        <div className={styles.emptyBox}>
          <EmptyState
            icon="export"
            title="No posters yet"
            action={
              <Link href="/editor?new=1" className={styles.ctaSmall}>
                <Icon name="plus" size={16} /> Make your first poster
              </Link>
            }
          >
            Posters you make are saved in this browser automatically. Nothing is uploaded.
          </EmptyState>
        </div>
      ) : null}
      {good.length > 0 ? (
        <ul className={styles.grid} aria-label="Saved posters">
          {good.map((row) => (
            <PosterCard
              key={row.poster.id}
              row={row}
              onDuplicate={(id) => void run(() => duplicatePoster(id), 'Poster duplicated.')}
              onDelete={(id) => void run(() => deletePoster(id), 'Poster deleted.')}
            />
          ))}
        </ul>
      ) : null}
      {broken.length > 0 ? (
        <div className={styles.broken}>
          <p>
            {broken.length === 1 ? 'One saved poster' : `${broken.length} saved posters`} could not
            be read (made by another version, or damaged).
          </p>
          <ul>
            {broken.map((row) => (
              <li key={row.id}>
                <code>{row.id.slice(0, 8)}</code>
                <Button
                  size="sm"
                  variant="danger"
                  icon="trash"
                  onClick={() => void run(() => deletePoster(row.id), 'Removed.')}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
