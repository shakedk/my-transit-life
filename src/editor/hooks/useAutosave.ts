'use client';
// Saves the poster to IndexedDB a moment after the last change, and right away when the page is
// hidden or closed. One save at a time; a change during a save schedules another.
//
// Two tabs on one poster: a save goes only over the stored copy this tab is based on (store
// savedAt, persistence savePosterOver). When another tab saved since, nothing is overwritten:
// the status turns to "conflict" and the editor offers to open the newer copy or keep this one.
// Tabs also tell each other when they save (BroadcastChannel), so the warning comes at once.
// Opening another poster first saves an edit still waiting for its save.

import { useEffect } from 'react';
import { z } from 'zod';
import type { Poster } from '@/domain/poster';
import { storageErrorMessage } from '../persistence/db';
import { savePosterOver } from '../persistence/posters';
import { savePosterUi } from '../persistence/poster-ui';
import { useEditorStore, type EditorStore } from '../store';

/** How long autosave waits after the last change. */
export const AUTOSAVE_DELAY_MS = 700;

/** The channel tabs announce saves on. */
export const SAVE_CHANNEL = 'transit-life-posters';

export const CONFLICT_MESSAGE = 'This poster was changed in another tab or window.';

const savedMessageSchema = z.object({
  type: z.literal('saved'),
  id: z.string().max(64),
  updatedAt: z.string().max(64),
});

interface Snapshot {
  poster: Poster;
  base: string | null;
  revision: number;
}

export function startAutosave(store: EditorStore, delayMs = AUTOSAVE_DELAY_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saving: Promise<void> = Promise.resolve();
  let pending = false;
  // Goes up when another poster is opened: older saves' results no longer touch the status.
  let generation = 0;
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SAVE_CHANNEL);

  /** Saves `snapshot`, or (left out) the store's poster as it is when the save runs. */
  const write = (snapshot?: Snapshot): Promise<void> => {
    const gen = generation;
    const current = () => gen === generation;
    saving = saving.then(async () => {
      const state = store.getState();
      const { poster, base, revision } = snapshot ?? {
        poster: state.poster,
        base: state.savedAt,
        revision: state.revision,
      };
      if (current()) state.setSaveStatus('saving');
      try {
        const result = await savePosterOver(poster, base);
        if (result.status === 'saved') {
          const message = { type: 'saved', id: poster.id, updatedAt: result.poster.updatedAt };
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel
          channel?.postMessage(message);
        }
        if (!current()) return;
        const now = store.getState();
        if (result.status === 'invalid') {
          now.setSaveStatus('error', `This poster could not be saved: ${result.error}`);
        } else if (result.status === 'conflict') {
          now.setSaveStatus('conflict', CONFLICT_MESSAGE);
        } else {
          now.setSavedAt(result.poster.updatedAt);
          // Only "saved" if nothing changed while we were writing.
          now.setSaveStatus(now.revision === revision ? 'saved' : 'unsaved');
        }
      } catch (error) {
        if (current()) store.getState().setSaveStatus('error', storageErrorMessage(error));
      }
    });
    return saving;
  };

  const save = (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!pending) return saving;
    pending = false;
    return write();
  };

  const unsubscribe = store.subscribe((state, previous) => {
    // Whether the map follows the routes is remembered per poster, beside the document.
    if (state.autoFit !== previous.autoFit && state.poster.id === previous.poster.id) {
      void savePosterUi(state.poster.id, { autoFit: state.autoFit });
    }
    // load() (open, import, reload) resets the revision to 0: nothing to save in the new poster,
    // but an edit to the previous one may still be waiting.
    if (state.revision === 0 && state.poster !== previous.poster) {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (pending && previous.saveStatus !== 'conflict') {
        void write({
          poster: previous.poster,
          base: previous.savedAt,
          revision: previous.revision,
        });
      }
      pending = false;
      generation += 1;
      return;
    }
    if (state.revision === previous.revision) return;
    pending = true;
    if (state.saveStatus !== 'saving' && state.saveStatus !== 'conflict') {
      state.setSaveStatus('unsaved');
    }
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void save(), delayMs);
  });

  // Another tab saved this poster: this tab's copy is now behind.
  const onMessage = (event: MessageEvent) => {
    const message = savedMessageSchema.safeParse(event.data);
    if (!message.success) return;
    const state = store.getState();
    if (message.data.id !== state.poster.id || message.data.updatedAt === state.savedAt) return;
    state.setSaveStatus('conflict', CONFLICT_MESSAGE);
  };
  channel?.addEventListener('message', onMessage);

  const flush = () => {
    if (pending) void save();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  // Closing the tab while its poster could not be saved: let the browser ask first.
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    const { saveStatus } = store.getState();
    if (saveStatus === 'error' || saveStatus === 'conflict') event.preventDefault();
  };
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    flush();
    unsubscribe();
    channel?.removeEventListener('message', onMessage);
    channel?.close();
    window.removeEventListener('pagehide', flush);
    window.removeEventListener('beforeunload', onBeforeUnload);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/** Autosaves the editor's poster while mounted. */
export function useAutosave(enabled: boolean): void {
  useEffect(() => (enabled ? startAutosave(useEditorStore) : undefined), [enabled]);
}
