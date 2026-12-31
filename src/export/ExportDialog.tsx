'use client';
// The print export dialog: pick PNG or PDF, the paper (A4–A0) and the DPI, and optionally "Print
// shop" (bleed and crop marks); see the size the file will have (and the DPI this browser can
// really make); export with a progress bar and Cancel; download the file. The editor's Export button opens it:
//
//   <ExportDialog open={open} onClose={…} poster={poster} stickerImages={stickerImages} />
//
// A native <dialog> (focus moves in, Escape closes; closing cancels a running export). The export
// code (deck.gl offscreen, pdf-lib, the encoding worker) loads only when Export is pressed.

import { track } from '@/analytics/track';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PAPER_SIZES, paperMm, type PaperSize } from '@/domain/paper';
import type { Poster } from '@/domain/poster';
import {
  Badge,
  Button,
  IconButton,
  Segmented,
  Switch,
  type SegmentOption,
} from '@/editor/ui/controls';
import type { RenderLayoutId } from '@/poster/layouts';
import type { LaneSnapshot } from '@/poster/PosterView';
import { isAbortError } from './abort';
import type { StickerImages } from './assets';
import type { ExportProgress } from './export-poster';
import { knownLimits, probeLimits } from './limits';
import {
  defaultDpi,
  DPI_CHOICES,
  formatBytes,
  maxDpi,
  PRINT_SHOP,
  resolveDpi,
  type DeviceLimits,
  type ExportFormat,
} from './plan';
import styles from './ExportDialog.module.css';

export interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  /** The poster to export (the editor store's document). */
  poster: Poster;
  /** Uploaded sticker images by asset id: blob: URLs, or the editor's { url, width, height }. */
  stickerImages?: StickerImages | undefined;
  /** PosterView's layoutOverride, if the preview uses one. */
  layoutOverride?: RenderLayoutId | undefined;
  /**
   * The lanes the preview's map drew (PosterView's onLanes), read when an export starts: the
   * print then has exactly the preview's lanes (ExportOptions.lanes).
   */
  lanes?: (() => LaneSnapshot | null) | undefined;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'running'; progress: ExportProgress | null }
  | {
      kind: 'done';
      url: string;
      name: string;
      bytes: number;
      seconds: number;
      warnings: string[];
      /** A small picture of the file (exportPoster's onThumbnail) as a data: URL, if made. */
      thumbnail: string | null;
    }
  | { kind: 'error'; message: string };

const FORMATS: readonly SegmentOption<ExportFormat>[] = [
  { value: 'png', label: 'PNG' },
  { value: 'pdf', label: 'PDF' },
];
const PAPERS: readonly SegmentOption<PaperSize>[] = PAPER_SIZES.map((p) => ({
  value: p,
  label: p,
}));

const formatInt = (n: number): string => n.toLocaleString('en-US');

export function ExportDialog({
  open,
  onClose,
  poster,
  stickerImages,
  layoutOverride,
  lanes,
}: ExportDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const descriptionId = useId();
  const [limits, setLimits] = useState<DeviceLimits>(knownLimits);
  const [format, setFormat] = useState<ExportFormat>('png');
  // Until the person picks one, the paper follows the poster's and the DPI the paper's default.
  const [paperChoice, setPaperChoice] = useState<PaperSize | null>(null);
  const [dpiChoice, setDpiChoice] = useState<number | null>(null);
  const [printShop, setPrintShop] = useState(false);
  const paper = paperChoice ?? poster.layout.paper;
  const dpi = dpiChoice ?? defaultDpi(paper, limits.lowMemory);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const controller = useRef<AbortController | null>(null);
  const downloadUrl = useRef<string | null>(null);

  const orientation = poster.layout.orientation;
  const size = useMemo(
    () => resolveDpi(paper, orientation, dpi, limits, printShop),
    [paper, orientation, dpi, limits, printShop],
  );
  const mm = paperMm(paper, orientation);
  const top = maxDpi(paper, orientation, limits, printShop ? PRINT_SHOP.slugMm : 0);
  const running = status.kind === 'running';

  // Open and close the native dialog with the prop; measure the browser's limits on first open.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      const measured = probeLimits();
      setLimits(measured);
    }
    if (!open && element.open) element.close();
  }, [open]);

  const forgetDownload = () => {
    if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    downloadUrl.current = null;
  };
  // Leaving: cancel a running export and free the file.
  useEffect(
    () => () => {
      controller.current?.abort();
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    },
    [],
  );

  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      if (status.kind !== 'running') {
        forgetDownload();
        setStatus({ kind: 'idle' });
      }
    };
  // A new paper starts at its own default DPI.
  const choosePaper = change((next: PaperSize) => {
    setPaperChoice(next);
    setDpiChoice(null);
  });

  const start = async () => {
    forgetDownload();
    const abort = new AbortController();
    controller.current = abort;
    const warnings: string[] = [];
    let thumbnail: string | null = null;
    const started = performance.now();
    setStatus({ kind: 'running', progress: null });
    try {
      const { exportPoster, exportFileName } = await import('./export-poster');
      const blob = await exportPoster(poster, {
        format,
        paper,
        dpi,
        printShop,
        signal: abort.signal,
        limits,
        stickerImages,
        layoutId: layoutOverride,
        lanes: lanes?.() ?? null,
        onProgress: (progress) => {
          if (!abort.signal.aborted) setStatus({ kind: 'running', progress });
        },
        onWarning: (message) => warnings.push(message),
        onThumbnail: (canvas) => {
          thumbnail = canvas.toDataURL('image/png');
        },
      });
      const seconds = (performance.now() - started) / 1000;
      track({
        name: 'export_done',
        props: { format, paper, seconds: Math.min(Math.round(seconds * 10) / 10, 3600) },
      });
      const url = URL.createObjectURL(blob);
      downloadUrl.current = url;
      setStatus({
        kind: 'done',
        url,
        name: exportFileName(poster, paper, size.dpi, format, printShop),
        bytes: blob.size,
        seconds,
        warnings,
        thumbnail,
      });
    } catch (error) {
      if (isAbortError(error)) setStatus({ kind: 'idle' });
      else {
        track({ name: 'export_failed', props: { format, paper } });
        setStatus({
          kind: 'error',
          message: error instanceof Error ? error.message : 'The export failed.',
        });
      }
    } finally {
      if (controller.current === abort) controller.current = null;
    }
  };

  const cancel = () => controller.current?.abort();
  // Closing ends the file's life: its URL (Download, Preview) is revoked.
  const close = () => {
    cancel();
    forgetDownload();
    setStatus({ kind: 'idle' });
    onClose();
  };

  const progress = status.kind === 'running' ? status.progress : null;
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="print-export-title"
      aria-describedby={descriptionId}
      onClose={close}
      data-testid="export-dialog"
    >
      <div className={styles.body}>
        <div className={styles.head}>
          <h2 id="print-export-title" className={styles.title}>
            Export for print
          </h2>
          <IconButton icon="close" label="Close" onClick={close} />
        </div>
        <p id={descriptionId} className={styles.lead}>
          {poster.text.title.trim() || poster.name} · {orientation}
        </p>

        <div className={styles.fields} aria-disabled={running || undefined}>
          <fieldset className={styles.fieldset} disabled={running}>
            <legend className={styles.visuallyHidden}>Export settings</legend>
            <Segmented
              label="Format"
              value={format}
              options={FORMATS}
              onChange={change(setFormat)}
            />
            <Segmented label="Paper" value={paper} options={PAPERS} onChange={choosePaper} />
            <Segmented
              label="Quality"
              value={String(dpi)}
              options={DPI_CHOICES.map((d) => ({ value: String(d), label: `${d} dpi` }))}
              onChange={change((value: string) => setDpiChoice(Number(value)))}
            />
            <Switch
              label="Print shop"
              hint={`${PRINT_SHOP.bleedMm} mm bleed on every side and crop marks, for a printer who trims`}
              checked={printShop}
              onChange={change(setPrintShop)}
            />
          </fieldset>
        </div>

        <dl className={styles.readout} data-testid="export-size">
          <div>
            <dt>Size</dt>
            <dd>
              {formatInt(size.page.width)} × {formatInt(size.page.height)} px ·{' '}
              {((size.page.width * size.page.height) / 1e6).toFixed(1)} MP
            </dd>
          </div>
          <div>
            <dt>Print</dt>
            <dd>
              {mm.width} × {mm.height} mm at {size.dpi} dpi
              {printShop
                ? ` · trimmed from ${mm.width + 2 * PRINT_SHOP.slugMm} × ${mm.height + 2 * PRINT_SHOP.slugMm} mm, ${PRINT_SHOP.bleedMm} mm bleed${format === 'pdf' ? ', TrimBox and BleedBox set' : ''}`
                : format === 'pdf'
                  ? ' · PDF page at the exact paper size'
                  : ''}
            </dd>
          </div>
        </dl>
        {size.limited ? (
          <output className={styles.warning} data-testid="export-limited">
            This browser can make {paper} at up to {top} dpi, so the file will be {size.dpi} dpi.
          </output>
        ) : null}

        {status.kind === 'running' ? (
          <div className={styles.progress}>
            <progress
              className={styles.bar}
              max={1}
              value={progress?.fraction ?? 0}
              aria-label="Export progress"
            />
            <p className={styles.status} aria-live="polite">
              {progress?.message ?? 'Starting…'}
            </p>
          </div>
        ) : null}
        {status.kind === 'done' ? (
          <output className={styles.done}>
            {status.thumbnail ? (
              // A data: URL of a small PNG we drew: nothing for next/image to do.
              // oxlint-disable-next-line nextjs/no-img-element -- see above
              <img
                className={styles.thumbnail}
                src={status.thumbnail}
                alt={`What ${status.name} looks like`}
                data-testid="export-thumbnail"
              />
            ) : null}
            <p className={styles.status}>
              <Badge tone="live">Ready</Badge> {status.name} · {formatBytes(status.bytes)} · made in{' '}
              {status.seconds.toFixed(1)} s
            </p>
            {status.warnings.length > 0 ? (
              <ul className={styles.warnings}>
                {status.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
          </output>
        ) : null}
        {status.kind === 'error' ? (
          <p className={styles.error} role="alert">
            {status.message}
          </p>
        ) : null}

        <p className={styles.note}>
          The export is made in this tab: keep it open until the file is ready. The data and map
          credits are printed on the poster.
        </p>

        <div className={styles.actions}>
          {running ? (
            <Button variant="secondary" onClick={cancel}>
              Cancel export
            </Button>
          ) : (
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
          )}
          {status.kind === 'done' ? (
            <>
              {/* The file itself, in a new tab (the browser's image or PDF viewer). */}
              <a
                className={styles.preview}
                href={status.url}
                target="_blank"
                rel="noopener"
                data-testid="export-preview"
              >
                Preview {format.toUpperCase()}
              </a>
              <a className={styles.download} href={status.url} download={status.name}>
                Download {format.toUpperCase()}
              </a>
            </>
          ) : (
            <Button
              variant="primary"
              icon="export"
              busy={running}
              disabled={running}
              onClick={() => void start()}
            >
              {running ? 'Exporting…' : `Export ${format.toUpperCase()}`}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
