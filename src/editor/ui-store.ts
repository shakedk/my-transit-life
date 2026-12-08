'use client';
// Editor UI state that is neither the document nor the selection: which step is open, and the
// toast messages. Kept apart from the document store so it never enters undo or autosave.

import { create } from 'zustand';
import type { LabelSpot } from './actions';

export const STEPS = ['network', 'routes', 'stops', 'style', 'stickers'] as const;
export type StepId = (typeof STEPS)[number];

export type ToastTone = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
}

interface UiState {
  step: StepId;
  setStep: (step: StepId) => void;
  toasts: Toast[];
  toast: (message: string, tone?: ToastTone) => void;
  dismiss: (id: number) => void;
}

let nextToast = 1;
const TOAST_MS = 5000;

export const useUiStore = create<UiState>()((set, get) => ({
  step: 'network',
  setStep: (step) => set({ step }),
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

/** Shows a toast from anywhere (event handlers, async code). */
export const toast = (message: string, tone?: ToastTone): void =>
  useUiStore.getState().toast(message, tone);
