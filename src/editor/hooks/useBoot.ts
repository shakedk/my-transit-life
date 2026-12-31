'use client';
// Opens the right poster when the editor mounts:
//   /editor?id=<id>  that saved poster;
//   /editor?new=1    a new poster (add &background=plain to start on the plain background,
//                    with no street tiles: the e2e tests do);
//   /editor          the poster this tab was editing (a reload), else a new one.
// The address bar is then tidied to /editor; sessionStorage remembers the poster for reloads.

import { useEffect, useState } from 'react';
import { localIdSchema } from '@/domain/ids';
import { createPoster, PLAIN_BASEMAP, type Poster } from '@/domain/poster';
import { storageErrorMessage } from '../persistence/db';
import { loadPoster } from '../persistence/posters';
import { loadPosterUi } from '../persistence/poster-ui';
import { currentPosterId, setCurrentPosterId } from '../persistence/prefs';
import { useEditorStore } from '../store';
import { toast, useUiStore } from '../ui-store';

export type BootState = 'loading' | 'ready';

export interface BootOptions {
  /** Makes new posters (tests start on the plain background); default: createPoster(). */
  newPoster?: (() => Poster) | undefined;
}

export function useBoot(options: BootOptions = {}): BootState {
  const [state, setState] = useState<BootState>('loading');
  const [newPoster] = useState(() => options.newPoster);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const plain = params.get('background') === 'plain';
    const requested = localIdSchema.safeParse(params.get('id'));
    const wantsNew = params.has('new');
    const id = wantsNew ? null : requested.success ? requested.data : currentPosterId();

    const open = async () => {
      const { load, setSaveStatus } = useEditorStore.getState();
      if (id) {
        try {
          const [loaded, ui] = await Promise.all([loadPoster(id), loadPosterUi(id)]);
          if (cancelled) return;
          if (loaded.status === 'found') {
            load(loaded.poster, { autoFit: ui?.autoFit });
            setCurrentPosterId(loaded.poster.id);
            // Returning to a poster: start where the work is.
            useUiStore.getState().setStep(loaded.poster.networks.length > 0 ? 'routes' : 'network');
            return;
          }
          if (loaded.status === 'invalid') {
            toast(
              `That poster could not be opened, so a new one was started. ${loaded.error}`,
              'error',
            );
          } else if (requested.success) {
            toast('That poster was not found, so a new one was started.', 'error');
          }
        } catch (error) {
          if (cancelled) return;
          toast(storageErrorMessage(error), 'error');
        }
      }
      const poster = newPoster
        ? newPoster()
        : createPoster(plain ? { basemap: PLAIN_BASEMAP } : {});
      load(poster);
      setSaveStatus('new');
      setCurrentPosterId(poster.id);
      useUiStore.getState().setStep('network');
    };

    void open().finally(() => {
      if (cancelled) return;
      if (window.location.search) window.history.replaceState(null, '', '/editor');
      setState('ready');
    });
    return () => {
      cancelled = true;
    };
  }, [newPoster]);

  return state;
}
