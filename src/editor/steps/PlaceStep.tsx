'use client';
// Step 1: where the poster is. The user finds a place (PlaceSearch); the poster's own map moves
// to it (framePlace), and the map's frame is the search area. "Transit in this area" lists the
// systems there by mode (usePosterAreaSystems; long-distance ones folded), and each mode's
// "Lines" opens the Lines step on that mode. After a pan or zoom, the canvas offers "Search this
// area" (PosterCanvas): the step never asks again on its own, as each area costs a call.
// Experts can still add a system by name ("Search by operator name instead": OperatorSearch).

import { useEffect, useId, useState } from 'react';
import type { AreaSystem, Place } from '@/domain/area';
import { framePlace } from '../actions';
import { placeLabel } from '../area';
import {
  searchThisArea,
  startSearchArea,
  useEmptySystems,
  usePosterAreaSystems,
  useSearchArea,
} from '../data/area-data';
import { foldedNames, groupByMode, longDistanceSystems, shownSystems, systemName } from '../lines';
import { MODE_ICONS, MODE_LABELS } from '../modes';
import { useEditorStore } from '../store';
import { useUiStore } from '../ui-store';
import { Button, Section, VisuallyHidden } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { OperatorSearch } from './OperatorSearch';
import { PlaceSearch } from './PlaceSearch';
import styles from './steps.module.css';

const EMPTY_AREA = 'No transit data for this area. Try a bigger area or another place.';

function AreaSystems() {
  const [retry, setRetry] = useState(0);
  const state = usePosterAreaSystems(retry);
  const empty = useEmptySystems();
  const longDistance = useUiStore((s) => s.longDistance);
  const setLongDistance = useUiStore((s) => s.setLongDistance);
  const setLinesMode = useUiStore((s) => s.setLinesMode);
  const setStep = useUiStore((s) => s.setStep);
  const farId = useId();

  if (state.status === 'idle') {
    return <p className={styles.muted}>Find a place to see the transit that runs there.</p>;
  }
  if (state.status === 'loading') {
    return (
      <div className={styles.skeletons} aria-busy="true" data-testid="area-systems">
        <span />
        <span />
        <span />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className={styles.inlineError} role="alert" data-testid="area-systems">
        <Icon name="alert" size={16} />
        <span>{state.error}</span>
        <Button size="sm" variant="ghost" onClick={() => setRetry((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  }

  const systems: AreaSystem[] = state.data;
  const far = longDistanceSystems(systems);
  const groups = groupByMode(shownSystems(systems, longDistance, empty));
  const open = (mode: AreaSystem['modes'][number]) => {
    setLinesMode(mode);
    setStep('lines');
  };
  return (
    <div data-testid="area-systems">
      {state.notice ? (
        <p className={styles.sampleNote} data-testid="area-notice">
          <Icon name="info" size={14} />
          <span>{state.notice}</span>
        </p>
      ) : null}
      {groups.length === 0 && far.length === 0 ? (
        <p className={styles.muted}>{EMPTY_AREA}</p>
      ) : null}
      {groups.length > 0 ? (
        <ul className={styles.modeList} aria-label="Transit by mode">
          {groups.map(({ mode, systems: list }) => (
            <li key={mode} className={styles.modeRow}>
              <span className={styles.modeIcon} aria-hidden="true">
                <Icon name={MODE_ICONS[mode]} size={18} />
              </span>
              <span className={styles.rowText}>
                <span className={styles.modeName}>{MODE_LABELS[mode]}</span>
                <span className={styles.rowDetail}>{list.map(systemName).join(' · ')}</span>
              </span>
              <button type="button" className={styles.modeLink} onClick={() => open(mode)}>
                <VisuallyHidden>{MODE_LABELS[mode]} </VisuallyHidden>
                Lines
                <Icon name="chevronRight" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {far.length > 0 ? (
        <div className={styles.farBlock}>
          <button
            type="button"
            className={styles.farToggle}
            aria-expanded={longDistance}
            aria-controls={farId}
            onClick={() => setLongDistance(!longDistance)}
          >
            <Icon name={longDistance ? 'chevronDown' : 'chevronRight'} size={14} />
            <span>Long distance: {foldedNames(far)}</span>
          </button>
          <p id={farId} className={styles.muted} hidden={!longDistance}>
            {far.map(systemName).join(', ')}. Their lines are in the modes above.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function PlaceStep() {
  const update = useEditorStore((s) => s.update);
  const setAutoFit = useEditorStore((s) => s.setAutoFit);
  const hasSystems = useEditorStore((s) => s.poster.networks.length > 0);
  const area = useSearchArea();
  const [byOperator, setByOperator] = useState(false);
  const operatorId = useId();

  // A poster with systems shows its own area at once; a new one waits for a place.
  useEffect(() => startSearchArea(hasSystems), [hasSystems]);

  const pick = (place: Place) => {
    // One undo step; the map then stays on the place when lines are added (no auto fit).
    update((p) => framePlace(p, place));
    setAutoFit(false);
    searchThisArea({ name: place.name, detail: place.detail });
  };

  return (
    <>
      <Section title="Find a place">
        <PlaceSearch value={area?.place?.name ?? ''} onPick={pick} />
        {area?.place ? (
          <p className={styles.placeNow} data-testid="place-now">
            <Icon name="pin" size={14} />
            <span>{placeLabel(area.place)}</span>
          </p>
        ) : null}
        <button
          type="button"
          className={styles.linkButton}
          aria-expanded={byOperator}
          aria-controls={operatorId}
          onClick={() => setByOperator((on) => !on)}
        >
          Search by operator name instead
        </button>
      </Section>
      <div id={operatorId} hidden={!byOperator}>
        {byOperator ? <OperatorSearch /> : null}
      </div>
      <Section title="Transit in this area">
        <AreaSystems />
      </Section>
    </>
  );
}
