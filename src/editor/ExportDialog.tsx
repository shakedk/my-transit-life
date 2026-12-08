'use client';
// PLACEHOLDER for phase 3: print export (PNG and PDF, A4 to A0). The top bar's Export button opens
// this dialog; phase 3 replaces its body with the real export (src/export). Until then it says so
// and offers the poster file instead. A native <dialog>: focus moves in, Escape closes.

import { useEffect, useRef } from 'react';
import { paperMm } from '@/domain/paper';
import { exportPosterJson } from './io/file-actions';
import { useEditorStore } from './store';
import { Badge, Button, IconButton } from './ui/controls';
import styles from './ExportDialog.module.css';

/** Phase 3 sets this to true when src/export lands. */
export const PRINT_EXPORT_READY = false;

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const layout = useEditorStore((s) => s.poster.layout);
  const mm = paperMm(layout.paper, layout.orientation);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="export-title" onClose={onClose}>
      <div className={styles.body}>
        <div className={styles.head}>
          <h2 id="export-title" className={styles.title}>
            Export for print
          </h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>
        <p className={styles.lead}>
          {layout.paper} {layout.orientation} · {mm.width} × {mm.height} mm
        </p>
        <ul className={styles.formats}>
          <li className={styles.format}>
            <span>
              <strong>PNG</strong>
              <span className={styles.muted}>High-resolution image, up to 300 dpi</span>
            </span>
            <Badge>Coming soon</Badge>
          </li>
          <li className={styles.format}>
            <span>
              <strong>PDF</strong>
              <span className={styles.muted}>Print-ready, A4 to A0</span>
            </span>
            <Badge>Coming soon</Badge>
          </li>
        </ul>
        <p className={styles.note}>
          Print export is on its way. Meanwhile you can save this poster as a file and open it again
          later, on any computer.
        </p>
        <div className={styles.actions}>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            icon="download"
            onClick={() => {
              void exportPosterJson(useEditorStore.getState().poster);
              onClose();
            }}
          >
            Save poster file
          </Button>
        </div>
      </div>
    </dialog>
  );
}
