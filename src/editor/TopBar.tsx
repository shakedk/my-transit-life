'use client';
// The editor's top bar: home, the poster's name (click to rename), its network, undo/redo, the
// save status, poster-file import/export, and Export (the print export dialog, PrintExport). On
// narrow screens it condenses: Import and Save file show only their icons, and a Properties
// button opens the properties drawer.

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { setName } from './actions';
import { exportPosterJson, importPosterJson } from './io/file-actions';
import { MAX_IMPORT_BYTES } from './io/poster-file';
import { PrintExport } from './PrintExport';
import { OrderPrint } from './shop/OrderPrint';
import { useEditorStore, type SaveStatus } from './store';
import { toast, useUiStore } from './ui-store';
import { Badge, Button, Group, IconButton, cx } from './ui/controls';
import { Icon, type IconName } from './ui/Icon';
import { Logo } from './ui/Logo';
import styles from './TopBar.module.css';

const SAVE_TEXT: Record<SaveStatus, { text: string; icon: IconName }> = {
  new: { text: 'Not saved yet', icon: 'cloud' },
  saved: { text: 'Saved', icon: 'cloudCheck' },
  unsaved: { text: 'Unsaved changes', icon: 'cloud' },
  saving: { text: 'Saving…', icon: 'cloud' },
  error: { text: 'Not saved', icon: 'cloudOff' },
  conflict: { text: 'Changed elsewhere', icon: 'alert' },
};

const isMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

function PosterName() {
  const name = useEditorStore((s) => s.poster.name);
  const update = useEditorStore((s) => s.update);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  const commit = () => {
    const next = draft.trim();
    if (next && next !== name) update((p) => setName(p, next));
    setEditing(false);
  };

  return (
    <h1 className={styles.title}>
      {editing ? (
        <input
          ref={input}
          className={styles.nameInput}
          aria-label="Poster name"
          value={draft}
          maxLength={200}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          className={styles.nameButton}
          title="Rename poster"
          onClick={() => {
            setDraft(name);
            setEditing(true);
          }}
        >
          <span className={styles.nameText}>{name || 'Untitled poster'}</span>
          <Icon name="pencil" size={14} className={styles.namePencil} />
          <span className={styles.visuallyHidden}>, rename</span>
        </button>
      )}
    </h1>
  );
}

function SaveIndicator() {
  const status = useEditorStore((s) => s.saveStatus);
  const error = useEditorStore((s) => s.saveError);
  const { text, icon } = SAVE_TEXT[status];
  return (
    <output
      className={cx(styles.save, (status === 'error' || status === 'conflict') && styles.saveError)}
      title={error ?? text}
      data-testid="save-status"
      data-status={status}
    >
      <Icon name={icon} size={16} />
      <span>{text}</span>
    </output>
  );
}

/** Opens and closes the properties drawer (shown only on narrow screens). */
function PropertiesToggle() {
  const selected = useEditorStore((s) => s.selection !== null);
  const select = useEditorStore((s) => s.select);
  const open = useUiStore((s) => s.inspectorOpen);
  const setOpen = useUiStore((s) => s.setInspectorOpen);
  const shown = open || selected;
  return (
    <IconButton
      icon="panel"
      label={shown ? 'Hide properties' : 'Show properties'}
      pressed={shown}
      aria-controls="inspector"
      className={styles.drawerOnly}
      onClick={() => {
        if (shown) {
          select(null);
          setOpen(false);
        } else setOpen(true);
      }}
    />
  );
}

/** `viewOnly` (a phone): only what looking at and exporting a poster needs. */
export function TopBar({ viewOnly = false }: { viewOnly?: boolean } = {}) {
  const networks = useEditorStore((s) => s.poster.networks);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const fileInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const mod = isMac() ? '⌘' : 'Ctrl+';

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast('That file is too big to be a poster.', 'error');
      return;
    }
    setImporting(true);
    const error = await importPosterJson(file);
    setImporting(false);
    if (error) toast(error, 'error');
  };

  return (
    <header className={styles.bar}>
      <div className={styles.left}>
        <Link href="/" className={styles.home} aria-label="Transit Life home">
          <Logo size={26} />
        </Link>
        <span className={styles.divider} aria-hidden="true" />
        <PosterName />
        {networks.length > 0 ? (
          <span className={styles.network}>
            <span className={styles.networkName}>{networks.map((n) => n.name).join(' + ')}</span>
            {/* Any sample network makes it sample data: trimmed, not every route. */}
            {networks.some((n) => n.source === 'sample') ? (
              <Badge tone="sample">Sample data</Badge>
            ) : (
              <Badge tone="live">Live data</Badge>
            )}
          </span>
        ) : null}
      </div>

      <div className={styles.center}>
        {viewOnly ? null : (
          <Group label="History" className={styles.history}>
            <IconButton icon="undo" label={`Undo (${mod}Z)`} disabled={!canUndo} onClick={undo} />
            <IconButton
              icon="redo"
              label={`Redo (${mod}${isMac() ? '⇧Z' : 'Y'})`}
              disabled={!canRedo}
              onClick={redo}
            />
          </Group>
        )}
        <SaveIndicator />
      </div>

      <div className={styles.right}>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className={styles.visuallyHidden}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void onImport(file);
          }}
          data-testid="import-file-input"
        />
        {viewOnly ? null : (
          <Button
            variant="ghost"
            icon="upload"
            busy={importing}
            onClick={() => fileInput.current?.click()}
            title="Open a poster file (.json)"
            className={styles.fileButton}
          >
            <span className={styles.buttonText}>Import</span>
          </Button>
        )}
        <Button
          variant="ghost"
          icon="download"
          onClick={() => void exportPosterJson(useEditorStore.getState().poster)}
          title="Download this poster as a file (.json)"
          className={styles.fileButton}
        >
          <span className={styles.buttonText}>Save file</span>
        </Button>
        {viewOnly ? null : <PropertiesToggle />}
        {viewOnly ? null : (
          <OrderPrint className={styles.fileButton} labelClassName={styles.buttonText} />
        )}
        <Button
          variant="primary"
          icon="export"
          aria-haspopup="dialog"
          onClick={() => setExportOpen(true)}
        >
          Export
        </Button>
      </div>
      {exportOpen ? <PrintExport onClose={() => setExportOpen(false)} /> : null}
    </header>
  );
}
