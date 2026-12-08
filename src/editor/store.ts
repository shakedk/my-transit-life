'use client';
// Agent C (editor UI) owns this file. PLACEHOLDER: replace the body, keep the exported names.
//
// The editor's one store (zustand): the poster being edited, with undo/redo. The real version
// keeps a bounded history, coalesces rapid edits (typing, dragging) into one undo step, and
// saves to IndexedDB (src/editor/persistence).

import { create } from 'zustand';
import { createPoster, type Poster } from '@/domain/poster';

export interface EditorState {
  poster: Poster;
  /** Applies an edit (a pure function of the current poster) as one undo step. */
  update: (edit: (poster: Poster) => Poster) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export const useEditorStore = create<EditorState>()((set) => ({
  poster: createPoster(),
  update: (edit) => set((state) => ({ poster: edit(state.poster) })),
  undo: () => {},
  redo: () => {},
  canUndo: false,
  canRedo: false,
}));
