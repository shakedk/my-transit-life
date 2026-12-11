'use client';
// Editor UI state that is neither the document nor the selection: which step is open, the toast
// messages, whether the properties panel is open on a tablet, and the preview's zoom. Kept apart
// from the document store so it never enters undo or autosave.

import { create } from 'zustand';
import type { LaneSnapshot } from '@/poster/PosterView';
import type { LabelSpot } from './actions';

export const STEPS = ['network', 'routes', 'stops', 'style', 'stickers'] as const;
export type StepId = (typeof STEPS)[number];

export type ToastTone = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
}

/** Preview zoom steps: 1 fits the poster in the canvas; more enlarges it (the canvas scrolls). */
export const ZOOM_STEPS = [1, 1.5, 2, 3, 4] as const;

interface UiState {
  step: StepId;
  setStep: (step: StepId) => void;
  /**
   * On narrow screens the properties panel is a drawer: open while something is selected, or
   * while this is on (the top bar's Properties button). Wide screens always show it.
   */
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
  /** The preview's zoom (one of ZOOM_STEPS). */
  zoom: number;
  setZoom: (zoom: number) => void;
  toasts: Toast[];
  toast: (message: string, tone?: ToastTone) => void;
  dismiss: (id: number) => void;
}

let nextToast = 1;
const TOAST_MS = 5000;

export const useUiStore = create<UiState>()((set, get) => ({
  step: 'network',
  setStep: (step) => set({ step }),
  inspectorOpen: false,
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  zoom: 1,
  setZoom: (zoom) => set({ zoom }),
  toasts: [],
  toast: (message, tone = 'info') => {
    const id = nextToast++;
    // Keep the last few; an identical message replaces the older copy.
    const others = get().toasts.filter((t) => t.message !== message);
    set({ toasts: [...others, { id, tone, message }].slice(-4) });
    setTimeout(() => get().dismiss(id), tone === 'error' ? TOAST_MS * 2 : TOAST_MS);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

/**
 * Where the map last drew each stop label (PosterView's onLabelsPlaced). Not state: nothing
 * re-renders on it; nudges and "place by hand" read it when they run.
 */
export const labelSpots: { current: ReadonlyMap<string, LabelSpot> } = { current: new Map() };

/**
 * The lanes the editor's map last drew (PosterView's onLanes). Not state either: the export reads
 * it when it starts, so the print has exactly the lanes on screen (src/map/lanes.ts).
 */
export const screenLanes: { current: LaneSnapshot | null } = { current: null };

/** Shows a toast from anywhere (event handlers, async code). */
export const toast = (message: string, tone?: ToastTone): void =>
  useUiStore.getState().toast(message, tone);
