'use client';
// The center of the editor: the poster preview (PosterView), scaled to fit, on a quiet canvas.
// It feeds PosterView the document, the selection and the uploaded sticker images, and turns its
// callbacks into store edits: pans and zooms, drags of stops, labels and stickers (each drag is
// one undo step; quick repeats of the same one merge), and selection. Clicking the empty canvas
// clears the selection. The map follows the routes until the user pans (store.ts autoFit); the
// "Fit" button brings it back.
//
// The toolbar under the poster zooms the preview (the canvas then scrolls), so a small screen can
// still show and drag every label; when the map reports labels too small to read, it says so and
// offers to zoom in. When the other paper orientation would print the routes notably larger, a
// quiet hint offers to switch (one click, one undo step).
//
// In the Place step the poster's map is the search area: after a pan or zoom, a "Search this
// area" pill over the map asks again (never on its own: each area costs a call), and the first
// time a hint says how it works.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import type { LonLat } from '@/domain/geo';
import { paperMm, posterUnits } from '@/domain/paper';
import type { PosterView as MapView, Poster, Sticker, StopLabel } from '@/domain/poster';
import { MIN_LABEL_PX } from '@/map/labels';
import { mapRect } from '@/poster/fit';
import {
  PosterView,
  suggestOrientation,
  type LabelPlacement,
  type LaneSnapshot,
  type MapStatus,
  type OrientationAdvice,
  type PosterSelection,
} from '@/poster/PosterView';
import {
  fitToRoutes,
  moveStop,
  setLabel,
  setOrientation,
  setView,
  updateSticker,
} from '../actions';
import { areaMoved } from '../area';
import { searchThisArea, useSearchArea } from '../data/area-data';
import { useEditorStore } from '../store';
import { labelSpots, screenLanes, useUiStore, ZOOM_STEPS } from '../ui-store';
import { Group } from '../ui/controls';
import { Icon } from '../ui/Icon';
import styles from './PosterCanvas.module.css';
import { useStickerImages } from './useStickerImages';

/** The poster's label size in CSS pixels at a preview `width` px wide. */
export function labelPixels(labelSize: number, width: number): number {
  return (labelSize * width) / 1000;
}

/**
 * The smallest zoom step at which labels of `labelSize` are readable (the map's MIN_LABEL_PX) at a
 * fitted preview `width` px wide.
 */
export function zoomForLabels(labelSize: number, width: number): number {
  const wanted = ZOOM_STEPS.find((z) => labelPixels(labelSize, width * z) >= MIN_LABEL_PX + 0.5);
  return wanted ?? ZOOM_STEPS.at(-1) ?? 1;
}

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

/**
 * Over the poster's map in the Place step: "Search this area" once the map moved since the last
 * search, and the first time a hint that the map is the search area.
 */
function AreaOverlay({ poster }: { poster: Poster }) {
  const step = useUiStore((s) => s.step);
  const hintDone = useUiStore((s) => s.areaHintDone);
  const setHintDone = useUiStore((s) => s.setAreaHintDone);
  const area = useSearchArea();
  const moved = areaMoved(area, poster.view);
  // The hint has done its job once the user moved the map.
  useEffect(() => {
    if (moved && area?.bbox) setHintDone();
  }, [moved, area?.bbox, setHintDone]);
  if (step !== 'place') return null;
  const hint = !hintDone && !moved && area?.bbox;
  if (!moved && !hint) return null;
  const units = posterUnits(poster.layout.paper, poster.layout.orientation);
  const rect = mapRect(poster);
  const box: CSSProperties = {
    left: `${(rect.x / units.width) * 100}%`,
    top: `${(rect.y / units.height) * 100}%`,
    width: `${(rect.width / units.width) * 100}%`,
    height: `${(rect.height / units.height) * 100}%`,
  };
  return (
    <div className={styles.areaOverlay} style={box}>
      {moved ? (
        <button type="button" className={styles.areaPill} onClick={() => searchThisArea()}>
          <Icon name="refresh" size={14} />
          Search this area
        </button>
      ) : null}
      {hint ? (
        <p className={styles.areaHint} role="note">
          The poster’s map is the search area. Pan or zoom, then search again.
        </p>
      ) : null}
    </div>
  );
}

/** The poster in the middle of the editor; `readOnly` (a phone) shows it without editing. */
export function PosterCanvas({ readOnly = false }: { readOnly?: boolean } = {}) {
  const poster = useEditorStore((s) => s.poster);
  const selection = useEditorStore((s) => s.selection);
  const update = useEditorStore((s) => s.update);
  const select = useEditorStore((s) => s.select);
  const setAutoFit = useEditorStore((s) => s.setAutoFit);
  const fit = useEditorStore((s) => s.fit);
  const autoFit = useEditorStore((s) => s.autoFit);

  // Uploaded stickers: blob: URLs made from the checked bytes in IndexedDB (revoked on cleanup).
  const images = useStickerImages(poster);
  const stickerImages = useMemo(
    () => Object.fromEntries(Object.entries(images).map(([id, image]) => [id, image.url])),
    [images],
  );

  const onViewChange = useCallback(
    (view: MapView) => {
      // A pan or zoom by hand: the map stops following the routes until "Fit". (After the edit,
      // so its undo step remembers that the map was following them.)
      update((p) => setView(p, view), { coalesce: 'view' });
      setAutoFit(false);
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
  const onLanes = useCallback((lanes: LaneSnapshot) => {
    screenLanes.current = lanes;
  }, []);
  const [status, setStatus] = useMapStatus();
  const zoom = useUiStore((s) => s.zoom);
  const setZoom = useUiStore((s) => s.setZoom);
  const scroller = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const keepCenter = useRef<{ x: number; y: number; zoom: number } | null>(null);

  // Zooming keeps the middle of what is shown in the middle.
  const zoomTo = (next: number) => {
    const el = scroller.current;
    if (el) {
      keepCenter.current = {
        x: (el.scrollLeft + el.clientWidth / 2) / Math.max(1, el.scrollWidth),
        y: (el.scrollTop + el.clientHeight / 2) / Math.max(1, el.scrollHeight),
        zoom: next,
      };
    }
    setZoom(next);
  };
  useLayoutEffect(() => {
    const el = scroller.current;
    const center = keepCenter.current;
    if (!el || !center || center.zoom !== zoom) return;
    keepCenter.current = null;
    el.scrollLeft = center.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = center.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);

  const units = posterUnits(poster.layout.paper, poster.layout.orientation);
  const mm = paperMm(poster.layout.paper, poster.layout.orientation);
  const frameStyle: CSSProperties & Record<'--ratio' | '--zoom', string> = {
    '--ratio': String(units.width / units.height),
    '--zoom': String(zoom),
  };
  const selectedRoute =
    selection?.kind === 'route' ? poster.routes.find((r) => r.id === selection.id) : undefined;
  const note = statusNote(status);
  // The map knows whether it has labels and how big it draws them.
  const labelsTooSmall = status?.labelsTooSmall ?? false;
  // Only while the map follows the routes: the advice compares fitted views.
  const advice = useOrientationAdvice(poster, autoFit);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const adviceKey = advice
    ? `${poster.id}:${poster.layout.paper}:${poster.layout.id}:${advice.orientation}`
    : null;
  const adviceText = advice
    ? `${advice.orientation === 'landscape' ? 'Landscape' : 'Portrait'} prints these routes ${advice.gain.toFixed(1)}× larger`
    : '';
  const switchOrientation = (orientation: OrientationAdvice['orientation']) => {
    // Switch and fit in one undo step, and follow the routes again.
    update((p) => fitToRoutes(setOrientation(p, orientation)));
    setAutoFit(true);
  };
  const index = ZOOM_STEPS.findIndex((z) => z >= zoom);
  const zoomIn = ZOOM_STEPS[index + 1];
  const zoomOut = index > 0 ? ZOOM_STEPS[index - 1] : undefined;

  return (
    <div className={styles.wrap}>
      <div
        ref={scroller}
        className={styles.canvas}
        data-zoom={zoom}
        data-testid="poster-canvas"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) select(null);
        }}
      >
        <div className={styles.stage} style={frameStyle}>
          <div
            ref={frame}
            className={styles.frame}
            data-selected={selection ? selection.kind : undefined}
          >
            <PosterView
              poster={poster}
              interactive={!readOnly}
              selection={readOnly ? null : selection}
              stickerImages={stickerImages}
              onViewChange={onViewChange}
              onSelect={onSelect}
              onStopMove={onStopMove}
              onLabelMove={onLabelMove}
              onStickerChange={onStickerChange}
              onLabelsPlaced={onLabelsPlaced}
              onLanes={onLanes}
              onMapStatus={setStatus}
              className={styles.poster}
            />
            {readOnly ? null : <AreaOverlay poster={poster} />}
          </div>
        </div>
      </div>
      <div className={styles.caption}>
        <p className={styles.paper}>
          {poster.layout.paper} ·{' '}
          {poster.layout.orientation === 'portrait' ? 'Portrait' : 'Landscape'} · {mm.width} ×{' '}
          {mm.height} mm
        </p>
        {labelsTooSmall ? (
          <output
            className={styles.note}
            data-testid="labels-too-small"
            title="The labels print at full size; zoom in to read and drag them here."
          >
            <span className={styles.noteText}>Labels are too small to read at this size</span>
            <button
              type="button"
              className={styles.noteAction}
              onClick={() =>
                zoomTo(Math.max(zoom, zoomForLabels(poster.style.labelSize, width / zoom)))
              }
            >
              Zoom in
            </button>
          </output>
        ) : advice && adviceKey !== dismissed ? (
          <output className={styles.note} data-testid="orientation-advice" title={adviceText}>
            <span className={styles.noteText}>{adviceText}</span>
            <button
              type="button"
              className={styles.noteAction}
              onClick={() => switchOrientation(advice.orientation)}
            >
              Switch to {advice.orientation}
            </button>
            <button
              type="button"
              className={styles.noteClose}
              aria-label="Dismiss the orientation hint"
              title="Dismiss"
              onClick={() => setDismissed(adviceKey)}
            >
              <Icon name="close" size={12} />
            </button>
          </output>
        ) : note ? (
          <output
            className={styles.note}
            data-testid="map-note"
            title={
              status?.labelsHidden
                ? `${note}. Select a stop to show its label and drag it into place, or hide some stops.`
                : note
            }
          >
            <span className={styles.noteText}>{note}</span>
          </output>
        ) : null}
        {poster.routes.length > 0 && !readOnly ? (
          <button
            type="button"
            className={styles.pill}
            onClick={() => fit(selectedRoute ? [selectedRoute.id] : undefined)}
            title="Center and zoom the map on the routes"
          >
            <Icon name="fit" size={14} />
            {selectedRoute ? `Fit to ${selectedRoute.shortName || 'route'}` : 'Fit to routes'}
          </button>
        ) : null}
        <Group label="Preview zoom" className={styles.zoom}>
          <button
            type="button"
            className={styles.zoomButton}
            aria-label="Zoom out the preview"
            title="Zoom out"
            disabled={zoomOut === undefined}
            onClick={() => zoomOut !== undefined && zoomTo(zoomOut)}
          >
            <Icon name="minus" size={14} />
          </button>
          <button
            type="button"
            className={styles.zoomValue}
            title="Fit the poster in the window"
            aria-label={`Preview at ${Math.round(zoom * 100)}%: fit to window`}
            disabled={zoom === 1}
            onClick={() => zoomTo(1)}
          >
            {zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}
          </button>
          <button
            type="button"
            className={styles.zoomButton}
            aria-label="Zoom in the preview"
            title="Zoom in"
            disabled={zoomIn === undefined}
            onClick={() => zoomIn !== undefined && zoomTo(zoomIn)}
          >
            <Icon name="plus" size={14} />
          </button>
        </Group>
      </div>
    </div>
  );
}

/** An element's width in CSS pixels, kept up to date. */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => setWidth(Math.round(el.getBoundingClientRect().width));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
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
        current.labelsHidden === next.labelsHidden &&
        current.labelsTooSmall === next.labelsTooSmall
          ? current
          : next,
      ),
    [],
  );
  return [status, onStatus];
}

/**
 * Whether the other orientation prints the routes notably larger (suggestOrientation: two fits,
 * a few milliseconds per edit), only while `enabled`. Worked out with the poster it is shown
 * beside, so advice for an older poster never shows.
 */
function useOrientationAdvice(poster: Poster, enabled: boolean): OrientationAdvice | null {
  return useMemo(
    () => (enabled && poster.routes.length > 0 ? suggestOrientation(poster) : null),
    [enabled, poster],
  );
}
