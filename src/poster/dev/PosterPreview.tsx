'use client';
// The dev preview (/dev/poster): every layout with a sample network, so people and agents can see
// the renderer without the editor. Query parameters:
//   (none)                      a grid of all layouts
//   ?layout=classic             one poster with a toolbar; it is interactive and applies its own
//                               callbacks like the editor would (drag labels, stops, stickers)
//   &sample=berlin-bus          another network        &basemap=plain|positron|liberty|bright|dark|fiord
//   &paper=A2 &orientation=landscape                   &shot=1  just the poster, for screenshots
//   &interactive=0              a still picture        &labels=all  every stop labelled
//   &sticker=1                  the dev upload sticker &zoom=1      zoomed in from the fit

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { OPENFREEMAP_STYLES, type Basemap, type Poster, type Sticker } from '@/domain/poster';
import { basemapChoices, mapboxToken } from '@/map/basemaps';
import {
  fitPosterView,
  LAYOUTS,
  PosterView,
  RENDER_LAYOUT_IDS,
  type MapStatus,
  type PosterSelection,
  type RenderLayoutId,
} from '../PosterView';
import type { PreviewParams } from './params';
import styles from './PosterPreview.module.css';
import { showcase } from './showcases';

function basemapFor(name: string | null, current: Basemap): Basemap {
  if (!name || name === 'plain')
    return current.kind === 'plain' ? current : { kind: 'plain', color: '#ece8df' };
  const choice = basemapChoices(mapboxToken()).find((c) =>
    name === 'mapbox'
      ? c.basemap.kind === 'mapbox'
      : c.basemap.kind === 'openfreemap' && c.basemap.style === name,
  );
  if (choice) return choice.basemap;
  const style = OPENFREEMAP_STYLES.find((s) => s === name);
  return style ? { kind: 'openfreemap', style, fallbackColor: '#e9e5dc' } : current;
}

/** A sticker drawn on a canvas at run time, standing in for an upload (PNG, blob: URL). */
function useDevSticker(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#f4c542';
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d1d1b';
    ctx.font = '700 64px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1902', 128, 118);
    ctx.font = '600 26px system-ui, sans-serif';
    ctx.fillText('SINCE', 128, 172);
    let created: string | null = null;
    canvas.toBlob((blob) => {
      if (!blob) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    }, 'image/png');
    return () => {
      if (created) URL.revokeObjectURL(created);
    };
  }, []);
  return url;
}

const DEV_STICKER: Sticker = {
  id: 'dev-sticker',
  source: { kind: 'upload', assetId: 'dev-sticker', mime: 'image/png', width: 256, height: 256 },
  x: 0.83,
  y: 0.2,
  size: 0.13,
  rotation: -8,
};

/** The `sticker=1` sticker: where the export's dev page puts it, near the map's left edge. */
const SHOT_STICKER: Sticker = { ...DEV_STICKER, x: 0.12, y: 0.62, size: 0.1 };

function buildPoster(params: PreviewParams, layout: RenderLayoutId): Poster {
  const base = showcase(layout, { sample: params.sample ?? undefined }).poster;
  const poster: Poster = {
    ...base,
    basemap: basemapFor(params.basemap, base.basemap),
    layout: {
      ...base.layout,
      paper: params.paper ?? base.layout.paper,
      orientation: params.orientation ?? base.layout.orientation,
    },
    stops:
      params.labels === 'all'
        ? base.stops.map((s) => ({ ...s, label: { ...s.label, visible: true } }))
        : base.stops,
    stickers: params.sticker ? [...base.stickers, SHOT_STICKER] : base.stickers,
  };
  const view = fitPosterView(poster, { layoutId: layout });
  return { ...poster, view: { ...view, zoom: view.zoom + params.zoom } };
}

function Single({ params, layout }: { params: PreviewParams; layout: RenderLayoutId }) {
  const [poster, setPoster] = useState(() => buildPoster(params, layout));
  const [selection, setSelection] = useState<PosterSelection | null>(null);
  const [log, setLog] = useState('Drag the map, a label, a stop or the sticker.');
  const [status, setStatus] = useState<MapStatus | null>(null);
  const sticker = useDevSticker();
  const images = useMemo(() => (sticker ? { 'dev-sticker': sticker } : undefined), [sticker]);

  const update = (edit: (p: Poster) => Poster, message: string) => {
    setPoster(edit);
    setLog(message);
  };
  const view = (
    <PosterView
      poster={poster}
      layoutOverride={layout}
      interactive={params.interactive}
      selection={selection}
      stickerImages={images}
      fit="contain"
      className={params.shot ? styles.shot : styles.single}
      mapboxToken={mapboxToken()}
      onMapStatus={setStatus}
      onSelect={(s) => {
        setSelection(s);
        setLog(s ? `Selected ${s.kind} ${s.id}` : 'Selection cleared');
      }}
      onViewChange={(v) =>
        update((p) => ({ ...p, view: v }), `View: ${v.center.join(', ')} @ ${v.zoom}`)
      }
      onLabelMove={(id, offset, anchor) =>
        update(
          (p) => ({
            ...p,
            stops: p.stops.map((s) =>
              s.id === id ? { ...s, label: { ...s.label, offset, anchor } } : s,
            ),
          }),
          `Label ${id} → [${offset.join(', ')}] ${anchor}`,
        )
      }
      onStopMove={(id, position) =>
        update(
          (p) => ({ ...p, stops: p.stops.map((s) => (s.id === id ? { ...s, position } : s)) }),
          `Stop ${id} → ${position.join(', ')}`,
        )
      }
      onStickerChange={(next) =>
        update(
          (p) => ({ ...p, stickers: p.stickers.map((s) => (s.id === next.id ? next : s)) }),
          `Sticker → x ${next.x}, y ${next.y}, size ${next.size}, ${next.rotation}°`,
        )
      }
    />
  );
  if (params.shot) return <main className={styles.shotPage}>{view}</main>;
  return (
    <main className={styles.page}>
      <header className={styles.toolbar}>
        <h1>Poster preview: {LAYOUTS[layout].label}</h1>
        <nav aria-label="Layouts">
          {RENDER_LAYOUT_IDS.map((id) => (
            <Link
              key={id}
              href={`/dev/poster?layout=${id}`}
              aria-current={id === layout ? 'page' : undefined}
            >
              {LAYOUTS[id].label}
            </Link>
          ))}
          <Link href="/dev/poster">All</Link>
        </nav>
        <button
          type="button"
          onClick={() =>
            update(
              (p) => ({ ...p, view: fitPosterView(p, { layoutId: layout }) }),
              'Fitted to all routes',
            )
          }
        >
          Fit to routes
        </button>
        <button
          type="button"
          onClick={() =>
            update(
              (p) => ({
                ...p,
                stickers: p.stickers.some((s) => s.id === DEV_STICKER.id)
                  ? p.stickers
                  : [...p.stickers, DEV_STICKER],
              }),
              'Sticker added',
            )
          }
        >
          Add sticker
        </button>
        <p className={styles.log} aria-live="polite">
          {log} · map: {status ? `${status.state}, ${status.routesDrawn} lines` : 'loading'}
          {status?.basemapError ? ` · tiles: ${status.basemapError}` : ''}
        </p>
      </header>
      {view}
    </main>
  );
}

function Grid() {
  const posters = useMemo(() => RENDER_LAYOUT_IDS.map((id) => showcase(id)), []);
  return (
    <main className={styles.page}>
      <header className={styles.toolbar}>
        <h1>Poster preview: all layouts</h1>
        <p className={styles.log}>
          Sample networks on the plain background. Open one to try dragging.
        </p>
      </header>
      <div className={styles.grid}>
        {posters.map(({ layout, poster }) => (
          <section key={layout} className={styles.card} aria-label={LAYOUTS[layout].label}>
            <h2>
              <Link href={`/dev/poster?layout=${layout}`}>{LAYOUTS[layout].label}</Link>
            </h2>
            <p>{LAYOUTS[layout].description}</p>
            <PosterView poster={poster} layoutOverride={layout} className={styles.thumb} />
          </section>
        ))}
      </div>
    </main>
  );
}

export function PosterPreview({ params }: { params: PreviewParams }) {
  // A new key per query starts the single view over with a fresh poster.
  return params.layout ? (
    <Single key={JSON.stringify(params)} params={params} layout={params.layout} />
  ) : (
    <Grid />
  );
}
