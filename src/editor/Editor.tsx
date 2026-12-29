'use client';
// The poster editor: top bar; on the left the five steps (place, lines, stops, style,
// stickers); the poster preview in the middle; the selected item's properties on the right.
// On a phone it opens view-only (the poster and Export, with a note), unless asked to edit.
// It opens the right poster (useBoot), autosaves it (useAutosave) and handles the keyboard
// shortcuts (useShortcuts). The document lives in store.ts; everything else is UI.

import { useState, type ReactNode } from 'react';
import type { Poster } from '@/domain/poster';
import { isStopShown } from './actions';
import { PosterCanvas } from './canvas/PosterCanvas';
import { useAutosave } from './hooks/useAutosave';
import { useBoot } from './hooks/useBoot';
import { usePhoneScreen } from './hooks/usePhoneScreen';
import { useShortcuts } from './hooks/useShortcuts';
import { Inspector } from './Inspector';
import { SaveProblem } from './SaveProblem';
import { LinesHelp, LinesStep } from './steps/LinesStep';
import { PlaceStep } from './steps/PlaceStep';
import { StickersStep } from './steps/StickersStep';
import { StopsStep } from './steps/StopsStep';
import { StyleStep } from './steps/StyleStep';
import { useSearchArea } from './data/area-data';
import { useEditorStore } from './store';
import { Toasts } from './Toasts';
import { TopBar } from './TopBar';
import { STEPS, useUiStore, type StepId } from './ui-store';
import { Button, cx } from './ui/controls';
import { Icon, type IconName } from './ui/Icon';
import { Logo } from './ui/Logo';
import theme from './ui/theme.module.css';
import styles from './Editor.module.css';

const STEP_INFO: Record<StepId, { label: string; title: string; help: ReactNode; icon: IconName }> =
  {
    place: {
      label: 'Place',
      title: 'Where do you ride?',
      help: 'A city, a borough or a neighbourhood.',
      icon: 'pin',
    },
    lines: {
      label: 'Lines',
      title: 'Pick your lines',
      help: <LinesHelp />,
      icon: 'lines',
    },
    stops: {
      label: 'Stops',
      title: 'Choose stops',
      help: 'Show the stations that matter and name them your way.',
      icon: 'stop',
    },
    style: {
      label: 'Style',
      title: 'Style the poster',
      help: 'Layout, paper, map background, colors and fonts.',
      icon: 'style',
    },
    stickers: {
      label: 'Stickers',
      title: 'Add stickers',
      help: 'Mark your places: home, work, the café.',
      icon: 'sticker',
    },
  };

function useStepDone(): Record<StepId, boolean> {
  const area = useSearchArea();
  const systems = useEditorStore((s) => s.poster.networks.length > 0);
  const lines = useEditorStore((s) => s.poster.routes.length > 0);
  const stops = useEditorStore((s) => s.poster.stops.some(isStopShown));
  const stickers = useEditorStore((s) => s.poster.stickers.length > 0);
  return { place: systems || Boolean(area?.bbox), lines, stops, style: false, stickers };
}

function StepRail() {
  const step = useUiStore((s) => s.step);
  const setStep = useUiStore((s) => s.setStep);
  const done = useStepDone();
  return (
    <nav className={styles.rail} aria-label="Steps">
      <ol className={styles.railList}>
        {STEPS.map((id, index) => {
          const info = STEP_INFO[id];
          const current = id === step;
          return (
            <li key={id}>
              <button
                type="button"
                className={cx(styles.railButton, current && styles.railButtonOn)}
                aria-current={current ? 'step' : undefined}
                onClick={() => setStep(id)}
              >
                <span className={styles.railIcon}>
                  <Icon name={info.icon} size={20} />
                  {done[id] ? (
                    <span className={styles.railDone} aria-hidden="true">
                      <Icon name="check" size={10} />
                    </span>
                  ) : null}
                </span>
                <span className={styles.railLabel}>
                  <span className={styles.visuallyHidden}>Step {index + 1}: </span>
                  {info.label}
                  {done[id] ? <span className={styles.visuallyHidden}> (done)</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function StepPanel() {
  const step = useUiStore((s) => s.step);
  const setStep = useUiStore((s) => s.setStep);
  const info = STEP_INFO[step];
  const index = STEPS.indexOf(step);
  const next = STEPS[index + 1];

  return (
    <section className={styles.panel} aria-labelledby="step-title">
      <header className={styles.panelHead}>
        <span className={styles.stepCount}>
          Step {index + 1} of {STEPS.length}
        </span>
        <h2 id="step-title" className={styles.panelTitle}>
          {info.title}
        </h2>
        <p className={styles.panelHelp}>{info.help}</p>
      </header>
      {/* Keyed by step, so a new step starts scrolled to its top. */}
      <div className={styles.panelBody} key={step}>
        {step === 'place' ? <PlaceStep /> : null}
        {step === 'lines' ? <LinesStep /> : null}
        {step === 'stops' ? <StopsStep /> : null}
        {step === 'style' ? <StyleStep /> : null}
        {step === 'stickers' ? <StickersStep /> : null}
      </div>
      {next ? (
        <footer className={styles.panelFoot}>
          <button type="button" className={styles.nextButton} onClick={() => setStep(next)}>
            Next: {STEP_INFO[next].label}
            <Icon name="chevronRight" size={16} />
          </button>
        </footer>
      ) : null}
    </section>
  );
}

function Loading() {
  return (
    <div className={styles.loading}>
      <Logo size={40} />
      <h1 className={styles.loadingTitle}>Opening the editor…</h1>
    </div>
  );
}

export interface EditorProps {
  /** Makes new posters; tests pass one on the plain background (no street tiles). */
  newPoster?: (() => Poster) | undefined;
}

/** On a phone: the editor is made for bigger screens; look at the poster, export it, or edit. */
function PhoneNote({ onEdit }: { onEdit: () => void }) {
  return (
    <aside className={styles.phoneNote} data-testid="phone-note" aria-label="About small screens">
      <Icon name="info" size={18} />
      <p>
        <strong>Transit Life is best on a tablet or computer.</strong> Here you can look at this
        poster and export it.
      </p>
      <Button size="sm" variant="secondary" onClick={onEdit}>
        Edit anyway
      </Button>
    </aside>
  );
}

export function Editor({ newPoster }: EditorProps = {}) {
  const boot = useBoot({ newPoster });
  const ready = boot === 'ready';
  const phone = usePhoneScreen();
  const [editAnyway, setEditAnyway] = useState(false);
  const viewOnly = phone && !editAnyway;
  useAutosave(ready);
  useShortcuts(ready && !viewOnly);

  return (
    <div className={cx(theme.theme, styles.root)}>
      {ready && viewOnly ? (
        <div className={cx(styles.shell, styles.viewOnly)}>
          <TopBar viewOnly />
          <PhoneNote onEdit={() => setEditAnyway(true)} />
          <main className={styles.canvas} aria-label="Poster preview">
            <PosterCanvas readOnly />
          </main>
        </div>
      ) : ready ? (
        <div className={styles.shell}>
          <TopBar />
          <StepRail />
          <StepPanel />
          <main className={styles.canvas} aria-label="Poster preview">
            <PosterCanvas />
          </main>
          <Inspector />
        </div>
      ) : (
        <Loading />
      )}
      {ready ? <SaveProblem /> : null}
      <Toasts />
    </div>
  );
}
