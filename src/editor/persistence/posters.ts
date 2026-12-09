// Saved posters in IndexedDB ("my posters"), by poster id. A record is the poster document
// itself (it carries its schemaVersion); reading one always goes through parsePoster(), which
// checks it and moves older versions forward (the schema's migrate()).

import { del, entries, get, set, update } from 'idb-keyval';
import { newLocalId } from '@/domain/ids';
import { parsePoster, POSTER_LIMITS, type ParseResult, type Poster } from '@/domain/poster';
import { collectUnusedAssets } from './assets';
import { postersStore } from './db';
import { forgetPosterUi } from './poster-ui';

export type LoadResult =
  | { status: 'found'; poster: Poster }
  | { status: 'missing' }
  | { status: 'invalid'; error: string };

/** A row in the "my posters" list: a readable poster, or one we could not read. */
export type SavedPoster = { ok: true; poster: Poster } | { ok: false; id: string; error: string };

/**
 * Saves a poster, stamping `updatedAt`. Checks it first, so a broken document never replaces a
 * good saved copy. Returns the saved poster or the reason it was refused.
 */
export async function savePoster(poster: Poster, now = new Date()): Promise<ParseResult<Poster>> {
  const checked = parsePoster({ ...poster, updatedAt: now.toISOString() });
  if (!checked.ok) return checked;
  await set(checked.value.id, checked.value, postersStore());
  return checked;
}

/** What savePosterOver did. */
export type GuardedSave =
  | { status: 'saved'; poster: Poster }
  | { status: 'invalid'; error: string }
  | { status: 'conflict' };

/** A stored record's `updatedAt`, or null when there is no record (or it has none). */
function storedUpdatedAt(record: unknown): string | null {
  if (typeof record !== 'object' || record === null || !('updatedAt' in record)) return null;
  return typeof record.updatedAt === 'string' ? record.updatedAt : null;
}

/**
 * Saves a poster (stamping `updatedAt`) only over the stored copy it was based on: `base` is that
 * copy's `updatedAt` (as opened or last saved here). When another tab saved a newer copy since,
 * nothing is written and the answer is a conflict, so one tab never silently overwrites another.
 * Reading and writing happen in one IndexedDB transaction.
 */
export async function savePosterOver(
  poster: Poster,
  base: string | null,
  now = new Date(),
): Promise<GuardedSave> {
  const checked = parsePoster({ ...poster, updatedAt: now.toISOString() });
  if (!checked.ok) return { status: 'invalid', error: checked.error };
  let conflict = false;
  await update(
    poster.id,
    (old: unknown) => {
      const stored = storedUpdatedAt(old);
      if (stored !== null && stored !== base) {
        conflict = true;
        return old;
      }
      return checked.value;
    },
    postersStore(),
  );
  return conflict ? { status: 'conflict' } : { status: 'saved', poster: checked.value };
}

export async function loadPoster(id: string): Promise<LoadResult> {
  const record: unknown = await get(id, postersStore());
  if (record === undefined) return { status: 'missing' };
  const parsed = parsePoster(record);
  return parsed.ok
    ? { status: 'found', poster: parsed.value }
    : { status: 'invalid', error: parsed.error };
}

/** Every saved poster, newest first; unreadable records last. */
export async function listPosters(): Promise<SavedPoster[]> {
  const rows: SavedPoster[] = [];
  for (const [key, value] of await entries(postersStore())) {
    const parsed = parsePoster(value);
    if (parsed.ok) rows.push({ ok: true, poster: parsed.value });
    else
      rows.push({
        ok: false,
        id: typeof key === 'string' ? key.slice(0, 64) : '?',
        error: parsed.error,
      });
  }
  return rows.toSorted((a, b) => {
    if (a.ok && b.ok) return b.poster.updatedAt.localeCompare(a.poster.updatedAt);
    return a.ok ? -1 : b.ok ? 1 : 0;
  });
}

/** Deletes a poster, then the uploaded images no other poster uses. */
export async function deletePoster(id: string): Promise<void> {
  await del(id, postersStore());
  await forgetPosterUi(id);
  await cleanUpAssets();
}

/** Copies a saved poster under a new id ("Copy of …"). Uploaded images are shared. */
export async function duplicatePoster(id: string, now = new Date()): Promise<Poster | null> {
  const loaded = await loadPoster(id);
  if (loaded.status !== 'found') return null;
  const stamp = now.toISOString();
  const copy: Poster = {
    ...loaded.poster,
    id: newLocalId(),
    name: `Copy of ${loaded.poster.name}`.slice(0, POSTER_LIMITS.name),
    createdAt: stamp,
    updatedAt: stamp,
  };
  const saved = await savePoster(copy, now);
  return saved.ok ? saved.value : null;
}

/** The asset ids a poster's stickers use. */
export function assetIdsOf(poster: Poster): string[] {
  const ids: string[] = [];
  for (const sticker of poster.stickers) {
    if (sticker.source.kind === 'upload') ids.push(sticker.source.assetId);
  }
  return ids;
}

/** Removes uploaded images that no saved poster uses (after a grace period, see assets.ts). */
export async function cleanUpAssets(graceMs?: number): Promise<number> {
  const used = new Set<string>();
  for (const row of await listPosters()) {
    if (row.ok) for (const id of assetIdsOf(row.poster)) used.add(id);
  }
  return collectUnusedAssets(used, graceMs);
}
