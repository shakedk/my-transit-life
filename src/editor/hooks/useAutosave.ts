'use client';
// Saves the poster to IndexedDB a moment after the last change, and right away when the page is
// hidden or closed. One save at a time; a change during a save schedules another.

import { useEffect } from 'react';
import { storageErrorMessage } from '../persistence/db';
import { savePoster } from '../persistence/posters';
import { useEditorStore, type EditorStore } from '../store';

/** How long autosave waits after the last change. */
export const AUTOSAVE_DELAY_MS = 700;

export function startAutosave(store: EditorStore, delayMs = AUTOSAVE_DELAY_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saving: Promise<void> = Promise.resolve();
  let pending = false;

  const save = (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!pending) return saving;
    pending = false;
    saving = saving.then(async () => {
      const { poster, revision, setSaveStatus } = store.getState();
      setSaveStatus('saving');
      try {
        const result = await savePoster(poster);
        if (!result.ok) {
          setSaveStatus('error', `This poster could not be saved: ${result.error}`);
          return;
        }
        // Only "saved" if nothing changed while we were writing.
        const now = store.getState();
        if (now.revision === revision) setSaveStatus('saved');
        else setSaveStatus('unsaved');
      } catch (error) {
        setSaveStatus('error', storageErrorMessage(error));
      }
    });
    return saving;
  };

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.revision === previous.revision) return;
    // load() resets the revision to 0: a freshly opened poster has nothing to save.
    if (state.revision === 0) {
      pending = false;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      return;
    }
    pending = true;
    if (state.saveStatus !== 'saving') state.setSaveStatus('unsaved');
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void save(), delayMs);
  });

  const flush = () => {
    if (pending) void save();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    flush();
    unsubscribe();
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/** Autosaves the editor's poster while mounted. */
export function useAutosave(enabled: boolean): void {
  useEffect(() => (enabled ? startAutosave(useEditorStore) : undefined), [enabled]);
}
