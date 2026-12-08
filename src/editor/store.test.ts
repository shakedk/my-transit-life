import { describe, expect, it } from 'vitest';
import { parsePoster } from '@/domain/poster';
import {
  addRoute,
  addSticker,
  isFittedView,
  setLayoutId,
  setOrientation,
  setPaper,
  setTitle,
  setView,
  updateSticker,
} from './actions';
import { changesMapFrame, COALESCE_MS, createEditorStore, HISTORY_LIMIT } from './store';
import { fixturePosterRoute, fixturePosterStops, testPoster } from './testing/fixtures';

function setup() {
  let time = 1_000_000;
  const clock = {
    advance: (ms: number) => {
      time += ms;
    },
  };
  const store = createEditorStore({ poster: testPoster(), now: () => time });
  return { store, clock };
}

const sticker = (id: string) => ({
  id,
  source: { kind: 'builtin' as const, id: 'heart' },
  x: 0.5,
  y: 0.5,
  size: 0.1,
  rotation: 0,
});

describe('editor store', () => {
  it('starts with no history and ignores edits that change nothing', () => {
    const { store } = setup();
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().canRedo).toBe(false);
    store.getState().update((p) => p);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().revision).toBe(0);
    // Undo and redo with nothing to do are harmless.
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().revision).toBe(0);
  });

  it('undoes and redoes edits in order', () => {
    const { store } = setup();
    const { update } = store.getState();
    update((p) => setTitle(p, 'One'));
    update((p) => setTitle(p, 'Two'));
    expect(store.getState().poster.text.title).toBe('Two');
    store.getState().undo();
    expect(store.getState().poster.text.title).toBe('One');
    expect(store.getState().canRedo).toBe(true);
    store.getState().undo();
    expect(store.getState().poster.text.title).toBe('');
    expect(store.getState().canUndo).toBe(false);
    store.getState().redo();
    store.getState().redo();
    expect(store.getState().poster.text.title).toBe('Two');
    expect(store.getState().canRedo).toBe(false);
  });

  it('drops the redo stack when a new edit comes after an undo', () => {
    const { store } = setup();
    store.getState().update((p) => setTitle(p, 'One'));
    store.getState().undo();
    store.getState().update((p) => setTitle(p, 'Other'));
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().future).toHaveLength(0);
  });

  it('coalesces rapid edits with the same key into one undo step', () => {
    const { store, clock } = setup();
    for (const title of ['T', 'Ti', 'Tit', 'Titl', 'Title']) {
      store.getState().update((p) => setTitle(p, title), { coalesce: 'title' });
      clock.advance(200);
    }
    expect(store.getState().past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().poster.text.title).toBe('');
  });

  it('starts a new step after a pause, a different key, a checkpoint or an undo', () => {
    const { store, clock } = setup();
    const type = (title: string, key = 'title') =>
      store.getState().update((p) => setTitle(p, title), { coalesce: key });
    type('a');
    clock.advance(COALESCE_MS + 1);
    type('ab'); // after a pause
    type('abc', 'other'); // another key
    store.getState().checkpoint();
    type('abcd', 'other'); // after a checkpoint
    expect(store.getState().past).toHaveLength(4);
    store.getState().undo();
    type('x', 'other'); // after an undo
    expect(store.getState().past).toHaveLength(4);
  });

  it('coalesces a drag (many sticker moves) into one step', () => {
    const { store, clock } = setup();
    store.getState().update((p) => addSticker(p, sticker('s1')));
    for (let i = 1; i <= 30; i++) {
      store.getState().update((p) => updateSticker(p, 's1', { x: 0.5 + i / 100 }), {
        coalesce: 'drag:s1',
      });
      clock.advance(16);
    }
    expect(store.getState().past).toHaveLength(2);
    store.getState().undo();
    expect(store.getState().poster.stickers[0]?.x).toBe(0.5);
  });

  it('keeps at most HISTORY_LIMIT undo steps', () => {
    const { store } = setup();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      store.getState().update((p) => setTitle(p, `t${i}`));
    }
    expect(store.getState().past).toHaveLength(HISTORY_LIMIT);
    for (let i = 0; i < HISTORY_LIMIT; i++) store.getState().undo();
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().poster.text.title).toBe('t19');
  });

  it('keeps the selection out of the history, and drops it when its item goes away', () => {
    const { store } = setup();
    store.getState().update((p) => addSticker(p, sticker('s1')));
    store.getState().select({ kind: 'sticker', id: 's1' });
    expect(store.getState().past).toHaveLength(1);
    expect(store.getState().revision).toBe(1);
    // Undo removes the sticker, so the selection goes too.
    store.getState().undo();
    expect(store.getState().selection).toBeNull();
    // Selecting something that does not exist selects nothing.
    store.getState().select({ kind: 'stop', id: 'nope' });
    expect(store.getState().selection).toBeNull();
  });

  it('load() replaces the document and clears history and selection', () => {
    const { store } = setup();
    store.getState().update((p) => setTitle(p, 'Old'));
    const other = testPoster('other');
    store.getState().load(other);
    const state = store.getState();
    expect(state.poster).toBe(other);
    expect(state.canUndo).toBe(false);
    expect(state.past).toHaveLength(0);
    expect(state.selection).toBeNull();
    expect(state.revision).toBe(0);
  });

  it('only ever holds posters the schema accepts', () => {
    const { store } = setup();
    const { update } = store.getState();
    update((p) => addRoute(p, fixturePosterRoute(0), fixturePosterStops(0)));
    update((p) => addRoute(p, fixturePosterRoute(1), fixturePosterStops(1)));
    update((p) => setTitle(p, 'x'.repeat(500)));
    update((p) => addSticker(p, { ...sticker('s1'), x: 7, size: -1, rotation: 9999 }));
    const result = parsePoster(store.getState().poster);
    expect(result.ok ? 'ok' : result.error).toBe('ok');
  });

  it('keeps the map fitted to the routes until the user pans, then leaves it alone', () => {
    const { store } = setup();
    const { update } = store.getState();
    expect(store.getState().autoFit).toBe(true);
    update((p) => addRoute(p, fixturePosterRoute(0), fixturePosterStops(0)));
    update((p) => addRoute(p, fixturePosterRoute(1), fixturePosterStops(1)));
    const fitted = store.getState().poster;
    expect(isFittedView(fitted)).toBe(true);
    // A new paper size refits in the same undo step.
    update((p) => setPaper(p, 'A1'));
    update((p) => setOrientation(p, 'landscape'));
    expect(isFittedView(store.getState().poster)).toBe(true);
    expect(store.getState().poster.view).not.toEqual(fitted.view);
    store.getState().undo();
    expect(store.getState().poster.layout.orientation).toBe('portrait');

    // A pan by hand turns following off: later changes keep the user's view.
    store.getState().setAutoFit(false);
    const moved = { ...store.getState().poster.view, zoom: 13 };
    update((p) => setView(p, moved));
    update((p) => setLayoutId(p, 'swiss'));
    update((p) => addRoute(p, fixturePosterRoute(2), fixturePosterStops(2)));
    expect(store.getState().poster.view).toEqual(moved);

    // "Fit" brings the routes back and follows them again; fitting one route does not.
    store.getState().fit(['r1']);
    expect(store.getState().autoFit).toBe(false);
    store.getState().fit();
    expect(store.getState().autoFit).toBe(true);
    expect(isFittedView(store.getState().poster)).toBe(true);
  });

  it('follows the routes after opening a fitted poster, not a moved one', () => {
    const { store } = setup();
    const poster = addRoute(testPoster(), fixturePosterRoute(0), fixturePosterStops(0));
    store.getState().load(poster);
    expect(store.getState().autoFit).toBe(true);
    store.getState().load(setView(poster, { ...poster.view, zoom: poster.view.zoom + 1 }));
    expect(store.getState().autoFit).toBe(false);
    // Edits that do not change the routes or the map's box never refit.
    expect(changesMapFrame(poster, setTitle(poster, 'x'))).toBe(false);
    expect(changesMapFrame(poster, setPaper(poster, 'A0'))).toBe(true);
  });
});
