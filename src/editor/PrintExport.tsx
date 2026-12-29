'use client';
// The top bar's Export: the print export dialog (src/export: PNG or PDF, A4 to A0) for the poster
// being edited, with its uploaded sticker images. Mounted only while open, so the images are read
// and the export code is loaded only when someone exports; closing it cancels a running export.

import { ExportDialog } from '@/export/ExportDialog';
import { useStickerImageState } from './canvas/useStickerImages';
import { useEditorStore } from './store';
import { screenLanes } from './ui-store';

const readScreenLanes = () => screenLanes.current;

export function PrintExport({ onClose }: { onClose: () => void }) {
  const poster = useEditorStore((s) => s.poster);
  // Wait for the upload images (a few milliseconds), so an export never misses a sticker.
  const { images, ready } = useStickerImageState(poster);
  if (!ready) return null;
  return (
    <ExportDialog
      open
      onClose={onClose}
      poster={poster}
      stickerImages={images}
      // The editor draws every layout as the document says: no override.
      layoutOverride={undefined}
      // The lanes on screen, so the print has the same ones (src/map/lanes.ts).
      lanes={readScreenLanes}
    />
  );
}
