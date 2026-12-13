// Per-poster editor state that is not part of the document, in IndexedDB beside the preferences:
// whether the map follows the routes (store.ts autoFit). It used to be guessed on every open from
// whether the map looked fitted, which went wrong after a label change, so a reload stopped the
// map from following layout and paper changes. Unreadable data counts as none.

import { del, get, set } from 'idb-keyval';
import { z } from 'zod';
import { prefsStore } from './db';

const posterUiSchema = z.object({ autoFit: z.boolean() });
export type PosterUi = z.infer<typeof posterUiSchema>;

const key = (posterId: string): string => `poster-ui:${posterId}`;

export async function loadPosterUi(posterId: string): Promise<PosterUi | null> {
  try {
    const parsed = posterUiSchema.safeParse(await get(key(posterId), prefsStore()));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function savePosterUi(posterId: string, ui: PosterUi): Promise<void> {
  try {
    await set(key(posterId), ui, prefsStore());
  } catch {
    // Not remembering it is harmless: the next open guesses from the map.
  }
}

export async function forgetPosterUi(posterId: string): Promise<void> {
  try {
    await del(key(posterId), prefsStore());
  } catch {
    // Nothing to clean up.
  }
}
