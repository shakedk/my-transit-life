'use client';
// The center of the editor: the poster preview (agent B's PosterView), scaled to fit, on a quiet
// canvas. It feeds PosterView the document and turns its callbacks into store edits: pans and
// zooms, drags of stops, labels and stickers (each drag coalesces into one undo step), and
// selection. Clicking the empty canvas clears the selection.

import { useCallback, useMemo, type CSSProperties } from 'react';
import type { LonLat } from '@/domain/geo';
import { paperMm, posterUnits } from '@/domain/paper';
import type { PosterView as MapView, Sticker } from '@/domain/poster';
import { mapboxToken } from '@/map/basemaps';
import { PosterView, type PosterSelection } from '@/poster/PosterView';
import { moveStop, setLabel, setView, updateSticker } from '../actions';
import { useEditorStore } from '../store';
import styles from './PosterCanvas.module.css';

export function PosterCanvas() {
  const poster = useEditorStore((s) => s.poster);
  const selection = useEditorStore((s) => s.selection);
  const update = useEditorStore((s) => s.update);
  const select = useEditorStore((s) => s.select);
  const token = useMemo(() => mapboxToken(), []);

  // TODO(merge): once agent B adds a prop for uploaded sticker images, add
  //   const stickerImages = useStickerImages(poster);   (./useStickerImages.ts)
  // and pass it to PosterView below.

  const onViewChange = useCallback(
    (view: MapView) => update((p) => setView(p, view), { coalesce: 'view' }),
    [update],
  );
  const onSelect = useCallback((next: PosterSelection | null) => select(next), [select]);
  const onStopMove = useCallback(
    (stopId: string, position: LonLat) =>
      update((p) => moveStop(p, stopId, position), { coalesce: `drag:stop:${stopId}` }),
    [update],
  );
  const onLabelMove = useCallback(
    (stopId: string, offset: [number, number]) =>
      update((p) => setLabel(p, stopId, { offset }), { coalesce: `drag:label:${stopId}` }),
    [update],
  );
  const onStickerChange = useCallback(
    (sticker: Sticker) =>
      update((p) => updateSticker(p, sticker.id, sticker), {
        coalesce: `drag:sticker:${sticker.id}`,
      }),
    [update],
  );

  const units = posterUnits(poster.layout.paper, poster.layout.orientation);
  const mm = paperMm(poster.layout.paper, poster.layout.orientation);
  const frameStyle: CSSProperties & Record<'--ratio', string> = {
    '--ratio': String(units.width / units.height),
  };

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
            onViewChange={onViewChange}
            onSelect={onSelect}
            onStopMove={onStopMove}
            onLabelMove={onLabelMove}
            onStickerChange={onStickerChange}
            className={styles.poster}
          />
        </div>
        <p className={styles.caption}>
          {poster.layout.paper} ·{' '}
          {poster.layout.orientation === 'portrait' ? 'Portrait' : 'Landscape'} · {mm.width} ×{' '}
          {mm.height} mm
        </p>
      </div>
    </div>
  );
}
