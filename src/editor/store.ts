'use client';
// The editor's one store (zustand): the poster being edited, its undo/redo history, and the UI
// state around it (selection, save status). Only the poster is the document: selection and save
// status never enter the history or the saved file.
//
// Every change goes through update(edit), where edit is a pure function of the poster (see
// actions.ts). Each update is one undo step, except that rapid edits with the same `coalesce`
// key (typing a title, dragging a slider, nudging with the arrow keys, a drag on the map) merge
// into one step, as long as each comes within COALESCE_MS of the previous one.

import { create } from 'zustand';
import { createPoster, type Poster } from '@/domain/poster';
import type { PosterSelection } from '@/poster/PosterView';
import { fitToRoutes, isFittedView, validSelection } from './actions';

/** Most undo steps kept. Older ones are dropped. */
export const HISTORY_LIMIT = 100;
/** Edits with the same coalesce key closer together than this merge into one undo step. */
export const COALESCE_MS = 1000;

export interface UpdateOptions {
  /** Merge with the previous edit when it had the same key and came within COALESCE_MS. */
  coalesce?: string | undefined;
}

export type SaveStatus = 'new' | 'saved' | 'unsaved' | 'saving' | 'error';

export interface EditorState {
  poster: Poster;
  /** Applies an edit (a pure function of the current poster) as one undo step. */
  update: (edit: (poster: Poster) => Poster, options?: UpdateOptions) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Ends the current coalescing run (a drag or slider released), so the next edit is new. */
  checkpoint: () => void;
  /** Replaces the document (open, new, import): clears the history and the selection. */
  load: (poster: Poster) => void;

  /** Earlier and later versions of the poster (undo and redo stacks, oldest first). */
  past: readonly Poster[];
  future: readonly Poster[];
  /** The last edit's coalesce key and time, for merging. */
  lastEdit: { key: string; at: number } | null;
  /** Goes up on every change to the poster (edit, undo, redo). Autosave watches it. */
  revision: number;

  /** What the user selected on the poster or in a list (not part of the document). */
  selection: PosterSelection | null;
  select: (selection: PosterSelection | null) => void;

  /**
   * True while the map follows the routes: adding or removing a route, or changing the layout,
   * paper or orientation, refits it in the same undo step. Panning or zooming by hand turns it
   * off; "Fit to routes" turns it back on. Opening a poster turns it on if its map is fitted.
   */
  autoFit: boolean;
  setAutoFit: (on: boolean) => void;
  /** Fits the map to some routes (all when left out or empty) as one undo step. */
  fit: (routeIds?: readonly string[]) => void;

  saveStatus: SaveStatus;
  saveError: string | null;
  setSaveStatus: (status: SaveStatus, error?: string | null) => void;
}

export interface EditorStoreOptions {
  /** The first poster (tests pass one with PLAIN_BASEMAP). */
  poster?: Poster;
  /** The clock for coalescing (tests pass a fake one). */
  now?: () => number;
}

/** True when an edit changed what the map must frame: the routes or the layout's map box. */
export function changesMapFrame(before: Poster, after: Poster): boolean {
  if (after.routes.length === 0) return false;
  const a = before.layout;
  const b = after.layout;
  if (a.id !== b.id || a.paper !== b.paper || a.orientation !== b.orientation) return true;
  if (before.routes.length !== after.routes.length) return true;
  return before.routes.some((r, i) => r.id !== after.routes[i]?.id);
}

export function createEditorStore(options: EditorStoreOptions = {}) {
  const now = options.now ?? (() => Date.now());
  return create<EditorState>()((set, get) => ({
    poster: options.poster ?? createPoster(),
    past: [],
    future: [],
    lastEdit: null,
    revision: 0,
    canUndo: false,
    canRedo: false,
    selection: null,
    autoFit: true,
    saveStatus: 'new',
    saveError: null,

    update: (edit, updateOptions) => {
      const state = get();
      let next = edit(state.poster);
      if (next === state.poster) return;
      if (state.autoFit && changesMapFrame(state.poster, next)) next = fitToRoutes(next);
      const at = now();
      const key = updateOptions?.coalesce;
      const merge =
        key !== undefined &&
        state.lastEdit !== null &&
        state.lastEdit.key === key &&
        at - state.lastEdit.at <= COALESCE_MS &&
        state.past.length > 0;
      const past = merge ? state.past : [...state.past, state.poster].slice(-HISTORY_LIMIT);
      set({
        poster: next,
        past,
        future: [],
        canUndo: past.length > 0,
        canRedo: false,
        lastEdit: key === undefined ? null : { key, at },
        revision: state.revision + 1,
        selection: validSelection(next, state.selection),
      });
    },

    undo: () => {
      const state = get();
      const previous = state.past.at(-1);
      if (!previous) return;
      const past = state.past.slice(0, -1);
      const future = [state.poster, ...state.future];
      set({
        poster: previous,
        past,
        future,
        canUndo: past.length > 0,
        canRedo: true,
        lastEdit: null,
        revision: state.revision + 1,
        selection: validSelection(previous, state.selection),
      });
    },

    redo: () => {
      const state = get();
      const next = state.future[0];
      if (!next) return;
      const past = [...state.past, state.poster].slice(-HISTORY_LIMIT);
      const future = state.future.slice(1);
      set({
        poster: next,
        past,
        future,
        canUndo: true,
        canRedo: future.length > 0,
        lastEdit: null,
        revision: state.revision + 1,
        selection: validSelection(next, state.selection),
      });
    },

    checkpoint: () => set({ lastEdit: null }),

    load: (poster) =>
      set({
        poster,
        past: [],
        future: [],
        canUndo: false,
        canRedo: false,
        lastEdit: null,
        revision: 0,
        selection: null,
        autoFit: isFittedView(poster),
        saveStatus: 'saved',
        saveError: null,
      }),

    select: (selection) => set({ selection: validSelection(get().poster, selection) }),

    setAutoFit: (autoFit) => {
      if (get().autoFit !== autoFit) set({ autoFit });
    },

    fit: (routeIds) => {
      get().update((p) => fitToRoutes(p, routeIds));
      // Following one route is a one-off; following them all is the default.
      set({ autoFit: !routeIds || routeIds.length === 0 });
    },

    setSaveStatus: (saveStatus, saveError = null) => set({ saveStatus, saveError }),
  }));
}

export type EditorStore = ReturnType<typeof createEditorStore>;

/** The app's editor store. */
export const useEditorStore: EditorStore = createEditorStore();
