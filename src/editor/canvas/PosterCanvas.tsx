'use client';
// The center of the editor: the poster preview (PosterView), scaled to fit, on a quiet canvas.
// It feeds PosterView the document, the selection and the uploaded sticker images, and turns its
// callbacks into store edits: pans and zooms, drags of stops, labels and stickers (each drag is
// one undo step; quick repeats of the same one merge), and selection. Clicking the empty canvas
// clears the selection. The map follows the routes until the user pans (store.ts autoFit); the
// "Fit" button brings it back.

import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import type { LonLat } from '@/domain/geo';
import { paperMm, posterUnits } from '@/domain/paper';
import type { PosterView as MapView, Sticker, StopLabel } from '@/domain/poster';
import { mapboxToken } from '@/map/basemaps';
import {
  PosterView,
  type LabelPlacement,
  type MapStatus,
  type PosterSelection,
} from '@/poster/PosterView';
import { moveStop, setLabel, setView, updateSticker } from '../actions';
import { useEditorStore } from '../store';
import { labelSpots } from '../ui-store';
import { Icon } from '../ui/Icon';
import styles from './PosterCanvas.module.css';
import { useStickerImages } from './useStickerImages';

/** The map's status for the caption: quiet unless something needs the user's attention. */
function statusNote(status: MapStatus | null): string | null {
  if (!status) return null;
  if (status.basemapError) return 'Street map unavailable: showing its background color';
  if (status.braidProblem) return 'Lines drawn without side-by-side bundling';
  if (status.labelsHidden > 0) {
    const n = status.labelsHidden;
    return `${n} label${n === 1 ? '' : 's'} hidden where ${n === 1 ? 'it' : 'they'} would overlap`;
  }
  return null;
}

export function PosterCanvas() {
  const poster = useEditorStore((s) => s.poster);
  const selection = useEditorStore((s) => s.selection);
  const update = useEditorStore((s) => s.update);
  const select = useEditorStore((s) => s.select);
  const setAutoFit = useEditorStore((s) => s.setAutoFit);
  const fit = useEditorStore((s) => s.fit);
  const token = useMemo(() => mapboxToken(), []);

  // Uploaded stickers: blob: URLs made from the checked bytes in IndexedDB (revoked on cleanup).
  const images = useStickerImages(poster);
  const stickerImages = useMemo(
    () => Object.fromEntries(Object.entries(images).map(([id, image]) => [id, image.url])),
    [images],
  );

  const onViewChange = useCallback(
    (view: MapView) => {
      // A pan or zoom by hand: the map stops following the routes until "Fit".
      setAutoFit(false);
      update((p) => setView(p, view), { coalesce: 'view' });
    },
    [update, setAutoFit],
  );
  const onSelect = useCallback((next: PosterSelection | null) => select(next), [select]);
  const onStopMove = useCallback(
    (stopId: string, position: LonLat) =>
      update((p) => moveStop(p, stopId, position), { coalesce: `drag:stop:${stopId}` }),
    [update],
  );
  const onLabelMove = useCallback(
    (stopId: string, offset: [number, number], anchor: StopLabel['anchor']) =>
      update((p) => setLabel(p, stopId, { offset, anchor }), {
        coalesce: `drag:label:${stopId}`,
      }),
    [update],
  );
  const onStickerChange = useCallback(
    (sticker: Sticker) =>
      update((p) => updateSticker(p, sticker.id, sticker), {
        coalesce: `drag:sticker:${sticker.id}`,
      }),
    [update],
  );
  const onLabelsPlaced = useCallback((placed: ReadonlyMap<string, LabelPlacement>) => {
    labelSpots.current = placed;
  }, []);
  const [status, setStatus] = useMapStatus();

  const units = posterUnits(poster.layout.paper, poster.layout.orientation);
  const mm = paperMm(poster.layout.paper, poster.layout.orientation);
  const frameStyle: CSSProperties & Record<'--ratio', string> = {
    '--ratio': String(units.width / units.height),
  };
  const selectedRoute =
    selection?.kind === 'route' ? poster.routes.find((r) => r.id === selection.id) : undefined;
  const note = statusNote(status);

  return (
    <div
      className={styles.canvas}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) select(null);
      }}
    >
      <div className={styles.stage} style={frameStyle}>
        <div className={styles.frame} data-selected={selection ? selection.kind : undefined}>
          <PosterView
            poster={poster}
            mapboxToken={token}
            interactive
            selection={selection}
            stickerImages={stickerImages}
            onViewChange={onViewChange}
            onSelect={onSelect}
            onStopMove={onStopMove}
            onLabelMove={onLabelMove}
            onStickerChange={onStickerChange}
            onLabelsPlaced={onLabelsPlaced}
            onMapStatus={setStatus}
            className={styles.poster}
          />
        </div>
        <div className={styles.caption}>
          <p className={styles.paper}>
            {poster.layout.paper} ·{' '}
            {poster.layout.orientation === 'portrait' ? 'Portrait' : 'Landscape'} · {mm.width} ×{' '}
            {mm.height} mm
          </p>
          {note ? (
            <output
              className={styles.note}
              data-testid="map-note"
              title="Select a stop to show its label and drag it into place, or hide some stops."
            >
              {note}
            </output>
          ) : null}
          {poster.routes.length > 0 ? (
            <button
              type="button"
              className={styles.fit}
              onClick={() => fit(selectedRoute ? [selectedRoute.id] : undefined)}
              title="Center and zoom the map on the routes"
            >
              <Icon name="fit" size={14} />
              {selectedRoute ? `Fit to ${selectedRoute.shortName || 'route'}` : 'Fit to routes'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The map's last status, kept only when a field the caption shows changed. */
function useMapStatus(): [MapStatus | null, (status: MapStatus) => void] {
  const [status, setStatus] = useState<MapStatus | null>(null);
  const onStatus = useCallback(
    (next: MapStatus) =>
      setStatus((current) =>
        current &&
        current.basemapError === next.basemapError &&
        current.braidProblem === next.braidProblem &&
        current.labelsHidden === next.labelsHidden
          ? current
          : next,
      ),
    [],
  );
  return [status, onStatus];
}
