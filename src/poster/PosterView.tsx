'use client';
// Draws a whole poster from its document: the paper at its exact aspect (A4–A0, portrait or
// landscape) scaled to fit, the layout's frame (title, subtitle, badge, legend, facts, credits,
// footer), the map (routes side by side with transit-braid, stops, labels) and the stickers.
// It reads nothing but its props, so the editor preview and the export draw the same thing.
//
// Interaction (when `interactive`): pan/zoom the map, click to select, drag labels, stops and
// stickers. Every change is reported through a callback; PosterView never edits the document.
// The map loads on the client only (next/dynamic, ssr: false): deck.gl, MapLibre and Mapbox
// need the browser.

import dynamic from 'next/dynamic';
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { posterUnits } from '@/domain/paper';
import type { Poster } from '@/domain/poster';
import { basemapAttribution, basemapBackground } from '@/map/basemaps';
import { mapboxNote, useMapboxStatus, usableMapboxToken } from '@/map/mapbox-token';
import { computeFrame } from './compute-frame';
import { fitFrame } from './fit-frame';
import { FrameItems } from './Frame';
import { labelObstacles } from './label-obstacles';
import type { RenderLayoutId } from './layouts';
import { canvasMeasure } from './measure';
import styles from './PosterView.module.css';
import { Stickers } from './Stickers';
import type { MapStatus, PosterCallbacks, PosterSelection } from './types';
import { useFontsReady } from './use-fonts';

export type { LabelPlacement, MapStatus, PosterCallbacks, PosterSelection } from './types';
export type { LaneSnapshot } from '@/map/lanes';
export { fitPosterView, suggestOrientation, type FitOptions, type OrientationAdvice } from './fit';
export { LAYOUTS, RENDER_LAYOUT_IDS, type RenderLayoutId } from './layouts';

const PosterMap = dynamic(() => import('@/map/PosterMap'), { ssr: false });

export interface PosterViewProps extends PosterCallbacks {
  poster: Poster;
  /** NEXT_PUBLIC_MAPBOX_TOKEN when set; without it Mapbox backgrounds draw their fallback color. */
  mapboxToken?: string | null | undefined;
  /** True in the editor (pan, zoom, select, drag); false for thumbnails and export. */
  interactive?: boolean | undefined;
  /** What is selected: a stop or label gets a ring, a sticker its handles. */
  selection?: PosterSelection | null | undefined;
  /** Uploaded sticker images by asset id, as blob: URLs the editor made from checked bytes. */
  stickerImages?: Readonly<Record<string, string>> | undefined;
  /**
   * `width` (default): the poster is as wide as its box (set the width with `className`) and as
   * tall as its paper. `contain`: it fills its box and fits the paper inside, centered.
   */
  fit?: 'width' | 'contain' | undefined;
  /** Draw in another layout than the document's (the dev preview's grid); default: its own. */
  layoutOverride?: RenderLayoutId | undefined;
  /** The map's progress: loading, ready (routes drawn), errors. */
  onMapStatus?: ((status: MapStatus) => void) | undefined;
  className?: string | undefined;
}

/** Watches an element's content size. */
function useSize(): [React.RefObject<HTMLElement | null>, { width: number; height: number }] {
  const ref = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => {
      const r = el.getBoundingClientRect();
      setSize((s) =>
        Math.abs(s.width - r.width) < 0.5 && Math.abs(s.height - r.height) < 0.5
          ? s
          : { width: r.width, height: r.height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

export function PosterView(props: PosterViewProps) {
  const {
    poster,
    mapboxToken = null,
    interactive = false,
    selection = null,
    stickerImages,
    fit = 'width',
    layoutOverride,
    onMapStatus,
    className,
    onViewChange,
    onSelect,
    onStopMove,
    onLabelMove,
    onStickerChange,
    onLabelsPlaced,
    onLanes,
  } = props;
  const [rootRef, box] = useSize();
  const units = posterUnits(poster.layout.paper, poster.layout.orientation);
  const aspect = units.height / units.width;
  const paperWidth = Math.max(
    0,
    fit === 'contain' ? Math.min(box.width, box.height / aspect) : box.width,
  );
  const paperHeight = paperWidth * aspect;
  const scale = paperWidth / units.width;

  const { basemap } = poster;
  const mapBackground = basemapBackground(basemap, poster.palette.paper);
  // A Mapbox map only with a token Mapbox accepted (one style request, cached): a revoked token
  // draws the fallback color, never a broken map.
  const mapbox = useMapboxStatus(mapboxToken, { enabled: basemap.kind === 'mapbox' });
  const usableToken = usableMapboxToken(mapboxToken, mapbox);
  const mapboxPending = basemap.kind === 'mapbox' && mapbox.state === 'checking';
  const mapboxProblem =
    mapboxNote(mapbox) ??
    (mapbox.state === 'missing' ? 'No Mapbox token: showing the fallback color' : null);
  // Mapbox draws nothing without a usable token, so it needs no credit then.
  const mapCredit = basemap.kind === 'mapbox' && !usableToken ? null : basemapAttribution(basemap);
  const frame = useMemo(
    () =>
      computeFrame(poster, {
        mapBackground,
        mapAttribution: mapCredit,
        layoutId: layoutOverride,
        placeholders: interactive,
      }),
    [poster, mapBackground, mapCredit, layoutOverride, interactive],
  );
  const fontsReady = useFontsReady([poster.fonts.title, poster.fonts.body]);
  const fitted = useMemo(
    () => (fontsReady ? fitFrame(frame, canvasMeasure) : null),
    [frame, fontsReady],
  );

  // Stickers and cards over the map: automatic labels keep out from under them.
  const obstacles = useMemo(
    () => labelObstacles(frame, poster.stickers, scale),
    [frame, poster.stickers, scale],
  );

  const mapRect = frame.map.rect;
  const mapStyle: CSSProperties = {
    left: `${mapRect.x * scale}px`,
    top: `${mapRect.y * scale}px`,
    width: `${mapRect.width * scale}px`,
    height: `${mapRect.height * scale}px`,
    background: mapBackground,
  };
  const rootStyle: CSSProperties =
    fit === 'contain' ? {} : { aspectRatio: `${units.width} / ${units.height}` };

  return (
    <figure
      ref={rootRef}
      className={`${styles.root} ${fit === 'contain' ? styles.contain : ''} ${className ?? ''}`}
      style={rootStyle}
      aria-label={`Poster preview: ${poster.text.title || 'untitled'}`}
      data-testid="poster-view"
      data-layout={frame.layoutId}
      data-fonts-ready={fontsReady}
    >
      <div
        className={styles.paper}
        style={{
          width: `${paperWidth}px`,
          height: `${paperHeight}px`,
          background: frame.background,
        }}
      >
        {fitted ? <FrameItems items={fitted.under} scale={scale} /> : null}
        <div className={styles.map} style={mapStyle}>
          {paperWidth > 0 ? (
            <PosterMap
              poster={poster}
              width={mapRect.width * scale}
              height={mapRect.height * scale}
              posterWidth={paperWidth}
              mapBackground={mapBackground}
              mapboxToken={usableToken}
              mapboxPending={mapboxPending}
              mapboxProblem={mapboxProblem}
              interactive={interactive}
              selection={selection}
              fontsReady={fontsReady}
              labelObstacles={obstacles}
              onViewChange={onViewChange}
              onSelect={onSelect}
              onStopMove={onStopMove}
              onLabelMove={onLabelMove}
              onLabelsPlaced={onLabelsPlaced}
              onLanes={onLanes}
              onStatus={onMapStatus}
            />
          ) : null}
        </div>
        {fitted ? <FrameItems items={fitted.over} scale={scale} /> : null}
        {poster.stickers.length > 0 ? (
          <Stickers
            stickers={poster.stickers}
            width={paperWidth}
            height={paperHeight}
            images={stickerImages}
            interactive={interactive}
            selectedId={selection?.kind === 'sticker' ? selection.id : null}
            onSelect={onSelect}
            onStickerChange={onStickerChange}
          />
        ) : null}
      </div>
    </figure>
  );
}
