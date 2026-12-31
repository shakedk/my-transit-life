'use client';
// "Find a place": a combobox (ARIA 1.2: the input owns a listbox of suggestions). The data
// layer's usePlaces debounces the search and cancels stale requests. Up and Down move through
// the suggestions, Enter picks one, Escape closes the list. Geoapify's credit shows under the
// suggestions whenever they come from Geoapify (its free plan's terms ask for it). When place
// search is off (no key, a limit), the server's reason shows, with the built-in sample places.

// The ARIA combobox pattern: the input keeps the focus and handles the keys for the options
// (aria-activedescendant), and a native <select> cannot show the detail lines.
// oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus

import { track } from '@/analytics/track';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { usePlaces } from '@/data/hooks';
import type { Place } from '@/domain/area';
import { Spinner, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { useNetworkProvider } from '../data/network-data';
import { useEditorStore } from '../store';
import styles from './steps.module.css';

/** The place's name with the part that matches `query` in bold. */
function Highlighted({ name, query }: { name: string; query: string }) {
  const q = query.trim().toLocaleLowerCase();
  const at = q ? name.toLocaleLowerCase().indexOf(q) : -1;
  if (at < 0) return <>{name}</>;
  return (
    <>
      {name.slice(0, at)}
      <strong>{name.slice(at, at + q.length)}</strong>
      {name.slice(at + q.length)}
    </>
  );
}

export function PlaceSearch({
  value,
  onPick,
}: {
  /** The name shown in the box (the place picked last). */
  value: string;
  onPick: (place: Place) => void;
}) {
  const provider = useNetworkProvider();
  // What the box shows, and what is searched: picking a place shows its name, searches nothing.
  const [text, setText] = useState(value);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [retry, setRetry] = useState(0);
  const inputId = useId();
  const listId = useId();
  // Places near the poster's map come first.
  const near = useEditorStore((s) => s.poster.view.center);
  const state = usePlaces(query, { provider, retry, near });

  const places = state.status === 'success' ? state.data.places : [];
  // Data gaps: searches with no place, and failed searches (the length only, never the text).
  useEffect(() => {
    if (state.status === 'success' && state.data.places.length === 0 && query.trim()) {
      track({ name: 'place_search_empty', props: { length: Math.min(query.trim().length, 80) } });
    }
    if (state.status === 'error')
      track({ name: 'data_error', props: { source: 'places', code: 'error' } });
  }, [state, query]);
  const attribution = state.status === 'success' ? state.data.attribution : null;
  const notice = state.status === 'success' ? state.notice : undefined;
  const searching = query.trim().length >= 2;
  const expanded = open && searching && state.status !== 'idle';
  const optionId = (i: number) => `${listId}-${i}`;

  const pick = (place: Place) => {
    track({
      name: 'place_selected',
      props: {
        place: place.name.slice(0, 80),
        kind: place.kind,
        detail: place.detail.slice(0, 120),
      },
    });
    setText(place.name);
    setQuery('');
    setOpen(false);
    setActive(-1);
    onPick(place);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!expanded) {
        setOpen(true);
        return;
      }
      if (places.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + places.length) % places.length);
    } else if (event.key === 'Enter') {
      const place = places[active] ?? (places.length === 1 ? places[0] : undefined);
      if (expanded && place) {
        event.preventDefault();
        pick(place);
      }
    } else if (event.key === 'Escape') {
      if (expanded) {
        event.preventDefault();
        setOpen(false);
        setActive(-1);
      }
    }
  };

  return (
    <div className={styles.combo}>
      <div className={styles.searchBox}>
        <Icon name="search" size={16} className={styles.searchIcon} />
        <label htmlFor={inputId} className={styles.visuallyHidden}>
          Find a place
        </label>
        <input
          id={inputId}
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
          className={styles.searchInput}
          placeholder="Kreuzberg, Brooklyn, Shibuya…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setQuery(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          autoComplete="off"
          spellCheck={false}
        />
        {state.status === 'loading' && searching ? <Spinner label="Searching places" /> : null}
      </div>
      <div className={styles.comboPopup} hidden={!expanded}>
        <div id={listId} role="listbox" aria-label="Places" className={styles.comboList}>
          {expanded
            ? places.map((place, i) => (
                <div
                  key={`${place.name}|${place.detail}|${place.center.join(',')}`}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  className={cx(styles.comboOption, i === active && styles.comboOptionActive)}
                  // Keep the focus in the box: a click must not blur it first.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(place)}
                  onMouseMove={() => setActive(i)}
                >
                  <span className={styles.comboName}>
                    <Highlighted name={place.name} query={query} />
                  </span>
                  <span className={styles.comboDetail}>{place.detail}</span>
                </div>
              ))
            : null}
        </div>
        {expanded && state.status === 'success' && places.length === 0 ? (
          <p className={styles.comboEmpty}>No places match “{query.trim()}”.</p>
        ) : null}
        {/* Places near the map come first, so a far place may need its city. */}
        {expanded && state.status === 'success' && attribution ? (
          <p className={styles.comboHint} data-testid="places-hint">
            Far away? Add the city name.
          </p>
        ) : null}
        {expanded && state.status === 'error' ? (
          <p className={styles.comboEmpty} role="alert">
            {state.error}{' '}
            <button
              type="button"
              className={styles.linkButton}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setRetry((n) => n + 1)}
            >
              Try again
            </button>
          </p>
        ) : null}
        {expanded && attribution && places.length > 0 ? (
          <p className={styles.comboCredit} data-testid="places-credit">
            {attribution}
          </p>
        ) : null}
      </div>
      {notice && searching ? (
        <p className={styles.sampleNote} data-testid="places-notice">
          <Icon name="info" size={14} />
          <span>{notice} Showing the sample places.</span>
        </p>
      ) : null}
    </div>
  );
}
