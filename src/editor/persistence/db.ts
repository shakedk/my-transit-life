// The editor's IndexedDB stores (idb-keyval: one database per store). Opened lazily, so nothing
// touches IndexedDB during server rendering. Everything read back is checked before use:
// posters with parsePoster(), assets and preferences with their own schemas.

import { createStore, type UseStore } from 'idb-keyval';

const stores = new Map<string, UseStore>();

function store(name: 'posters' | 'assets' | 'prefs'): UseStore {
  let found = stores.get(name);
  if (!found) {
    found = createStore(`transit-life-${name}`, name);
    stores.set(name, found);
  }
  return found;
}

/** Saved posters, by poster id. */
export const postersStore = (): UseStore => store('posters');
/** Uploaded sticker images, by asset id. */
export const assetsStore = (): UseStore => store('assets');
/** Small preferences: recent networks. */
export const prefsStore = (): UseStore => store('prefs');

/** A short, safe message for a storage failure (private mode, quota, blocked). */
export function storageErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'Your browser is out of storage space for posters.';
  }
  return 'Your browser’s storage is not available (private browsing can block it).';
}
