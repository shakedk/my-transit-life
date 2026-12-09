// True on a screen narrower than PHONE_MAX_WIDTH CSS px (a phone held upright). Transit Life is
// made for tablets and computers (owner's answer 16): on a phone the editor shows the poster to
// look at and export, with a note, unless the person chooses to edit anyway.

import { useSyncExternalStore } from 'react';

/** Below this width (CSS px), the editor opens view-only. */
export const PHONE_MAX_WIDTH = 640;

const QUERY = `(max-width: ${PHONE_MAX_WIDTH - 0.02}px)`;

function subscribe(onChange: () => void): () => void {
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

const snapshot = (): boolean => window.matchMedia(QUERY).matches;
// The server (and the first render) assumes a big screen: the editor renders only in the browser.
const serverSnapshot = (): boolean => false;

export function usePhoneScreen(): boolean {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
