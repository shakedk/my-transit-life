'use client';
// A notice that stays while the poster can't be saved as it is:
//   - conflict: another tab or window saved this poster since this tab opened it. Open that newer
//     copy (this tab's unsaved changes are dropped), or keep this tab's copy (it replaces the
//     other one).
//   - error: the browser's storage refused it (private mode, full): save it as a file instead.

import { useState } from 'react';
import { exportPosterJson } from './io/file-actions';
import { storageErrorMessage } from './persistence/db';
import { loadPoster } from './persistence/posters';
import { loadPosterUi } from './persistence/poster-ui';
import { useEditorStore } from './store';
import { toast } from './ui-store';
import { Button } from './ui/controls';
import { Icon } from './ui/Icon';
import styles from './Editor.module.css';

/** Opens the stored copy of the poster in this tab (dropping this tab's unsaved changes). */
export async function openStoredCopy(): Promise<void> {
  const { poster, load } = useEditorStore.getState();
  try {
    const [loaded, ui] = await Promise.all([loadPoster(poster.id), loadPosterUi(poster.id)]);
    if (loaded.status === 'found') load(loaded.poster, { autoFit: ui?.autoFit });
    else toast('The other copy is gone (deleted?): keep this one to save it again.', 'error');
  } catch (error) {
    toast(storageErrorMessage(error), 'error');
  }
}

/** Keeps this tab's copy: it is saved over the newer stored one. */
export async function keepThisCopy(): Promise<void> {
  const { poster, setSavedAt, setSaveStatus, touch } = useEditorStore.getState();
  try {
    const loaded = await loadPoster(poster.id);
    setSavedAt(loaded.status === 'found' ? loaded.poster.updatedAt : null);
    setSaveStatus('unsaved');
    touch();
  } catch (error) {
    toast(storageErrorMessage(error), 'error');
  }
}

export function SaveProblem() {
  const status = useEditorStore((s) => s.saveStatus);
  const [busy, setBusy] = useState(false);
  if (status !== 'conflict' && status !== 'error') return null;
  const run = (action: () => Promise<void>) => {
    setBusy(true);
    void action().finally(() => setBusy(false));
  };
  return (
    <div className={styles.saveProblem} role="alert" data-testid="save-problem">
      <Icon name="alert" size={18} />
      {status === 'conflict' ? (
        <>
          <p className={styles.saveProblemText}>
            <strong>This poster was changed in another tab or window.</strong> Changes made here are
            not saved until you choose.
          </p>
          <div className={styles.saveProblemActions}>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(keepThisCopy)}>
              Keep this version
            </Button>
            <Button size="sm" variant="primary" busy={busy} onClick={() => run(openStoredCopy)}>
              Open the newer version
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className={styles.saveProblemText}>
            <strong>Your browser is not saving this poster.</strong> Save it as a file to keep your
            work.
          </p>
          <div className={styles.saveProblemActions}>
            <Button
              size="sm"
              variant="primary"
              icon="download"
              onClick={() => void exportPosterJson(useEditorStore.getState().poster)}
            >
              Save file
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
