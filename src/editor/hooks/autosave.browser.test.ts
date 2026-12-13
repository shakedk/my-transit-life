// Runs in real Chromium: autosave over IndexedDB with two editors on one poster (two tabs), the
// per-poster "map follows routes" flag, and an edit made just before another poster is opened.
import { clear } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setTitle, setSubtitle } from '../actions';
import { assetsStore, postersStore, prefsStore } from '../persistence/db';
import { loadPoster, savePoster, savePosterOver } from '../persistence/posters';
import { loadPosterUi } from '../persistence/poster-ui';
import { createEditorStore } from '../store';
import { testPoster } from '../testing/fixtures';
import { startAutosave } from './useAutosave';

const stops: (() => void)[] = [];
const until = async (check: () => boolean | Promise<boolean>, ms = 3000) => {
  const end = Date.now() + ms;
  // oxlint-disable-next-line no-await-in-loop -- polling
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out');
    // oxlint-disable-next-line no-await-in-loop -- polling
    await new Promise((r) => setTimeout(r, 20));
  }
};

beforeEach(async () => {
  await Promise.all([clear(postersStore()), clear(assetsStore()), clear(prefsStore())]);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

/** An editor (a tab) on the stored poster `id`, autosaving after 10 ms. */
async function openTab(id: string) {
  const loaded = await loadPoster(id);
  if (loaded.status !== 'found') throw new Error('not stored');
  const store = createEditorStore();
  store.getState().load(loaded.poster);
  stops.push(startAutosave(store, 10));
  return store;
}

describe('saving over the copy a tab is based on', () => {
  it('refuses to overwrite a newer copy, and says so', async () => {
    const stored = await savePoster(testPoster('p1'), new Date('2026-12-09T08:00:00Z'));
    if (!stored.ok) throw new Error(stored.error);
    const base = stored.value.updatedAt;
    const first = await savePosterOver(setTitle(stored.value, 'A'), base);
    expect(first.status).toBe('saved');
    // The same base again: the stored copy moved on, so this is a conflict.
    expect((await savePosterOver(setTitle(stored.value, 'B'), base)).status).toBe('conflict');
    const now = await loadPoster('p1');
    expect(now.status === 'found' && now.poster.text.title).toBe('A');
    // A new poster (no stored copy) saves whatever its base.
    expect((await savePosterOver(testPoster('p2'), 'whatever')).status).toBe('saved');
  });
});

describe('two tabs on one poster', () => {
  it('the later tab gets a conflict instead of silently overwriting', async () => {
    await savePoster(testPoster('p1'));
    const tab1 = await openTab('p1');
    const tab2 = await openTab('p1');
    tab1.getState().update((p) => setTitle(p, 'From tab 1'));
    await until(() => tab1.getState().saveStatus === 'saved');
    // Tab 2 hears about it at once (BroadcastChannel), before it even edits.
    await until(() => tab2.getState().saveStatus === 'conflict');
    tab2.getState().update((p) => setSubtitle(p, 'From tab 2'));
    await new Promise((r) => setTimeout(r, 100));
    expect(tab2.getState().saveStatus).toBe('conflict');
    const stored = await loadPoster('p1');
    expect(stored.status === 'found' && stored.poster.text).toEqual({
      title: 'From tab 1',
      subtitle: '',
    });
  });
});

describe('opening another poster', () => {
  it('first saves an edit still waiting for its save', async () => {
    await savePoster(testPoster('p1'));
    await savePoster(testPoster('p2'));
    const loaded = await loadPoster('p2');
    if (loaded.status !== 'found') throw new Error('not stored');
    const tab = await openTab('p1');
    stops.pop()?.();
    stops.push(startAutosave(tab, 5000)); // a long delay: the edit is still pending
    tab.getState().update((p) => setTitle(p, 'Typed just now'));
    tab.getState().load(loaded.poster);
    await until(async () => {
      const p1 = await loadPoster('p1');
      return p1.status === 'found' && p1.poster.text.title === 'Typed just now';
    });
    // The newly opened poster has nothing to save.
    expect(tab.getState().saveStatus).toBe('saved');
  });
});

describe('whether the map follows the routes', () => {
  it('is remembered per poster', async () => {
    await savePoster(testPoster('p1'));
    const tab = await openTab('p1');
    tab.getState().setAutoFit(false);
    await until(async () => (await loadPosterUi('p1'))?.autoFit === false);
    tab.getState().setAutoFit(true);
    await until(async () => (await loadPosterUi('p1'))?.autoFit === true);
    expect(await loadPosterUi('nope')).toBeNull();
  });
});
