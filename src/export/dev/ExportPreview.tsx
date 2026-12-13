'use client';
// /dev/export: the print export on its own, without the editor. It shows a sample poster (the
// dev preview's showcases, plain background by default, plus a built-in and an uploaded
// sticker), an Export button that opens the real ExportDialog, and a test handle,
// window.transitLifeExport, that e2e/export.spec.ts drives.
// Sample data only; no API, no key. Query: ?layout=classic|full-bleed|swiss|framed
// &sample=berlin-ubahn|… &basemap=plain|positron|… &paper=A4…A0 &orientation=… (dev/params.ts).

import { useEffect, useMemo, useState } from 'react';
import { OPENFREEMAP_STYLES, type Basemap, type Poster } from '@/domain/poster';
import { Button } from '@/editor/ui/controls';
import theme from '@/editor/ui/theme.module.css';
import { mapboxToken } from '@/map/basemaps';
import type { PreviewParams } from '@/poster/dev/params';
import { showcase } from '@/poster/dev/showcases';
import { fitPosterView } from '@/poster/fit';
import {
  PosterView,
  type LaneSnapshot,
  type MapStatus,
  type RenderLayoutId,
} from '@/poster/PosterView';
import { ExportDialog } from '../ExportDialog';
import type { ExportOptions, ExportProgress } from '../export-poster';
import styles from './ExportPreview.module.css';

/** What a test gets back from one export. */
export interface ExportRun {
  /** The file, base64. */
  base64: string;
  type: string;
  bytes: number;
  progress: number[];
  phases: string[];
  warnings: string[];
  /** Map tiles rendered. */
  tiles: number;
  width: number;
  height: number;
  dpi: number;
  milliseconds: number;
  /** Renderer boxes left in the page afterwards (should be 0). */
  leftovers: number;
  /** The preview map's lanes were handed to the export (`screenLanes`). */
  lanesGiven: boolean;
}

/** run()'s options: the export's own, plus whether to hand it the preview map's lanes. */
export type RunOptions = Omit<ExportOptions, 'signal' | 'onProgress' | 'onWarning' | 'lanes'> & {
  /** Pass the lanes the preview's map drew, as the editor does (src/map/lanes.ts). */
  screenLanes?: boolean;
};

export interface ExportTestHandle {
  poster: Poster;
  layout: RenderLayoutId;
  run: (options: RunOptions) => Promise<ExportRun>;
  /** True once the preview's map has drawn its lanes (for `screenLanes`). */
  lanesReady: () => boolean;
  /** Starts an export and cancels it after `afterTiles` map tiles; resolves with the error name. */
  cancelAfter: (
    options: Omit<ExportOptions, 'signal' | 'onProgress' | 'onWarning'>,
    afterTiles: number,
  ) => Promise<{ error: string; leftovers: number }>;
}

declare global {
  interface Window {
    transitLifeExport?: ExportTestHandle;
  }
}

function basemapFor(name: string | null, current: Basemap): Basemap {
  if (!name || name === 'plain')
    return current.kind === 'plain' ? current : { kind: 'plain', color: '#ece8df' };
  const style = OPENFREEMAP_STYLES.find((s) => s === name);
  return style ? { kind: 'openfreemap', style, fallbackColor: '#e9e5dc' } : current;
}

function buildPoster(params: PreviewParams, layout: RenderLayoutId): Poster {
  const base = showcase(layout, { sample: params.sample ?? undefined }).poster;
  const poster: Poster = {
    ...base,
    basemap: basemapFor(params.basemap, base.basemap),
    layout: {
      ...base.layout,
      paper: params.paper ?? 'A4',
      orientation: params.orientation ?? base.layout.orientation,
    },
  };
  return {
    ...poster,
    view: fitPosterView(poster, { layoutId: layout }),
    // One built-in sticker and one "upload", so the export draws both kinds.
    stickers: [
      ...poster.stickers,
      {
        id: 'dev-star',
        source: { kind: 'builtin', id: 'star' },
        x: 0.9,
        y: 0.86,
        size: 0.06,
        rotation: 12,
      },
      { id: 'dev-upload', source: DEV_UPLOAD, x: 0.12, y: 0.62, size: 0.1, rotation: -8 },
    ],
  };
}

const DEV_UPLOAD = {
  kind: 'upload',
  assetId: 'dev-upload',
  mime: 'image/png',
  width: 256,
  height: 256,
} as const;

/** A PNG drawn at run time, standing in for an uploaded sticker (a blob: URL, as the editor's). */
function useDevUpload(): string | null {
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
    ctx.font = '700 72px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1902', 128, 132);
    let created: string | null = null;
    let cancelled = false;
    canvas.toBlob((blob) => {
      if (!blob || cancelled) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    }, 'image/png');
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, []);
  return url;
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const leftovers = (): number => document.querySelectorAll('[data-export-renderer]').length;

/** The lanes the preview's map last drew (PosterView's onLanes), as the editor keeps them. */
const previewLanes: { current: LaneSnapshot | null } = { current: null };
const rememberLanes = (lanes: LaneSnapshot) => {
  previewLanes.current = lanes;
};
const readLanes = () => previewLanes.current;

function testHandle(
  poster: Poster,
  layout: RenderLayoutId,
  stickerImages: Readonly<Record<string, string>>,
): ExportTestHandle {
  return {
    poster,
    layout,
    lanesReady: () => previewLanes.current !== null,
    run: async ({ screenLanes = false, ...options }) => {
      const { exportPoster } = await import('../export-poster');
      const lanes = screenLanes ? previewLanes.current : null;
      const progress: number[] = [];
      const phases: string[] = [];
      const warnings: string[] = [];
      const seen: { last: ExportProgress | null } = { last: null };
      const started = performance.now();
      const blob = await exportPoster(poster, {
        layoutId: layout,
        stickerImages,
        ...options,
        lanes,
        onProgress: (p: ExportProgress) => {
          progress.push(p.fraction);
          phases.push(p.phase);
          seen.last = p;
        },
        onWarning: (w) => warnings.push(w),
      });
      const milliseconds = performance.now() - started;
      return {
        base64: await toBase64(blob),
        type: blob.type,
        bytes: blob.size,
        progress,
        phases,
        warnings,
        tiles: seen.last?.tiles ?? 0,
        width: seen.last?.width ?? 0,
        height: seen.last?.height ?? 0,
        dpi: seen.last?.dpi ?? 0,
        milliseconds,
        leftovers: leftovers(),
        lanesGiven: lanes !== null,
      };
    },
    cancelAfter: async (options, afterTiles) => {
      const { exportPoster } = await import('../export-poster');
      const abort = new AbortController();
      try {
        await exportPoster(poster, {
          layoutId: layout,
          stickerImages,
          ...options,
          signal: abort.signal,
          onProgress: (p) => {
            if (p.tilesDone >= afterTiles) abort.abort();
          },
        });
        return { error: 'none', leftovers: leftovers() };
      } catch (error) {
        return {
          error: error instanceof DOMException || error instanceof Error ? error.name : 'unknown',
          leftovers: leftovers(),
        };
      }
    },
  };
}

export function ExportPreview({ params }: { params: PreviewParams }) {
  const layout: RenderLayoutId = params.layout ?? 'classic';
  const poster = useMemo(() => buildPoster(params, layout), [params, layout]);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<MapStatus | null>(null);
  const upload = useDevUpload();
  const stickerImages = useMemo(() => (upload ? { 'dev-upload': upload } : null), [upload]);

  // The test handle appears once the upload's image exists.
  useEffect(() => {
    if (!stickerImages) return undefined;
    window.transitLifeExport = testHandle(poster, layout, stickerImages);
    return () => {
      delete window.transitLifeExport;
    };
  }, [poster, layout, stickerImages]);

  return (
    <main className={`${theme.theme} ${styles.page}`}>
      <header className={styles.toolbar}>
        <h1>Print export (dev)</h1>
        <Button variant="primary" icon="export" onClick={() => setOpen(true)}>
          Export…
        </Button>
        <span className={styles.status} data-testid="preview-status">
          Map: {status?.state ?? 'loading'}
        </span>
      </header>
      <PosterView
        poster={poster}
        layoutOverride={layout}
        fit="contain"
        className={styles.poster}
        mapboxToken={mapboxToken()}
        stickerImages={stickerImages ?? undefined}
        onMapStatus={setStatus}
        onLanes={rememberLanes}
      />
      <ExportDialog
        open={open}
        onClose={() => setOpen(false)}
        poster={poster}
        mapboxToken={mapboxToken()}
        stickerImages={stickerImages ?? undefined}
        layoutOverride={layout}
        lanes={readLanes}
      />
    </main>
  );
}
