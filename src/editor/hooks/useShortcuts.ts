'use client';
// Keyboard shortcuts:
//   ⌘/Ctrl+Z undo · ⌘/Ctrl+Shift+Z or Ctrl+Y redo
//   Delete / Backspace: remove the selected sticker or route, hide the selected stop or label
//   Arrow keys: nudge the selected item (Shift: 10×) · Escape: clear the selection
// They stay out of the way of typing: nothing fires while focus is in a text field, and the
// arrow keys leave radio groups, sliders and lists alone. Undo and redo still work from a slider
// or a switch (they have no undo of their own). Nothing fires inside a dialog (the export), so a
// key pressed there never edits the poster behind it.

import { useEffect } from 'react';
import { deleteSelection, nudgeSelection } from '../actions';
import { useEditorStore } from '../store';
import { labelSpots } from '../ui-store';

/** Poster units one arrow press moves; Shift multiplies by 10. */
export const NUDGE_UNITS = 2;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(
      target.type,
    );
  }
  return false;
}

/** Fields with their own undo (text): ⌘Z there undoes the typing, not the poster. */
function hasOwnUndo(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement && target.type === 'range') return false;
  return isTyping(target);
}

/** Elements that use the arrow keys themselves. */
function usesArrows(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement && (target.type === 'radio' || target.type === 'range')) {
    return true;
  }
  return (
    target.closest('[role="listbox"],[role="tablist"],[role="radiogroup"],[role="menu"]') !== null
  );
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function inDialog(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('dialog') !== null;
}

export function handleShortcut(event: KeyboardEvent): boolean {
  if (inDialog(event.target)) return false;
  const store = useEditorStore.getState();
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();

  if (mod && !event.altKey && (key === 'z' || key === 'y')) {
    if (hasOwnUndo(event.target)) return false; // the field's own undo
    if (key === 'y' || event.shiftKey) store.redo();
    else store.undo();
    return true;
  }
  if (mod || event.altKey || isTyping(event.target)) return false;

  if (event.key === 'Escape' && store.selection) {
    store.select(null);
    return true;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && store.selection) {
    const selection = store.selection;
    store.update((poster) => deleteSelection(poster, selection));
    return true;
  }
  const arrow = ARROWS[event.key];
  if (arrow && store.selection && !usesArrows(event.target)) {
    const step = NUDGE_UNITS * (event.shiftKey ? 10 : 1);
    const selection = store.selection;
    const spots = labelSpots.current;
    store.update(
      (poster) => nudgeSelection(poster, selection, arrow[0] * step, arrow[1] * step, spots),
      { coalesce: `nudge:${selection.kind}:${selection.id}` },
    );
    return true;
  }
  return false;
}

export function useShortcuts(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (handleShortcut(event)) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
