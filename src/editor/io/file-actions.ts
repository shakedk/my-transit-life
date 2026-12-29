'use client';
// The top bar's file commands, as plain async functions: download the poster as a file, and
// import one (checked, images re-encoded, saved as a new poster, then opened).

import type { Poster } from '@/domain/poster';
import { getAsset, putAsset } from '../persistence/assets';
import { storageErrorMessage } from '../persistence/db';
import { savePoster } from '../persistence/posters';
import { setCurrentPosterId } from '../persistence/prefs';
import { cleanImageBytes } from '../stickers/upload';
import { useEditorStore } from '../store';
import { toast, useUiStore } from '../ui-store';
import {
  buildPosterFile,
  downloadPosterFile,
  importPosterFile,
  posterFileName,
  readPosterFile,
} from './poster-file';

export async function exportPosterJson(poster: Poster): Promise<void> {
  try {
    const file = await buildPosterFile(poster, getAsset);
    downloadPosterFile(file, posterFileName(poster));
    toast('Poster file downloaded.', 'success');
  } catch (error) {
    toast(`The poster file could not be made. ${storageErrorMessage(error)}`, 'error');
  }
}

/** Imports a poster file and opens it. Returns the error message, or null on success. */
export async function importPosterJson(file: File): Promise<string | null> {
  const read = await readPosterFile(file);
  if (!read.ok) return read.error;
  try {
    const imported = await importPosterFile(read.value, {
      cleanImage: (bytes) => cleanImageBytes(bytes),
      storeImage: (image) => putAsset(image),
    });
    const saved = await savePoster(imported.poster);
    if (!saved.ok) return saved.error;
    useEditorStore.getState().load(saved.value);
    setCurrentPosterId(saved.value.id);
    useUiStore.getState().setStep(saved.value.networks.length > 0 ? 'routes' : 'network');
    toast(`Opened “${saved.value.name}”.`, 'success');
    for (const warning of imported.warnings) toast(warning, 'error');
    return null;
  } catch (error) {
    return storageErrorMessage(error);
  }
}
