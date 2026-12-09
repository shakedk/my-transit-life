'use client';
// Step 5: stickers. Our built-in set (static SVG files, shown with <img>), and uploads: PNG, JPEG
// or WebP only, checked and re-encoded (stickers/upload.ts) before they are stored. Never SVG
// from the user, never inlined markup. Selected stickers are edited in the right panel.

import { useEffect, useId, useRef, useState } from 'react';
import { newLocalId } from '@/domain/ids';
import { POSTER_LIMITS, type Sticker, type StickerSource } from '@/domain/poster';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_DIMENSION } from '@/domain/stickers';
import { addSticker } from '../actions';
import { useAssetUrl } from '../canvas/useStickerImages';
import { putAsset } from '../persistence/assets';
import { storageErrorMessage } from '../persistence/db';
import { BUILTIN_STICKERS, builtinLabel, builtinStickerUrl } from '../stickers/builtin';
import { cleanUpload, UploadError } from '../stickers/upload';
import { useEditorStore } from '../store';
import { Section, cx } from '../ui/controls';
import { Icon } from '../ui/Icon';
import styles from './steps.module.css';

/** Where a new sticker goes: near the middle, fanned out so new ones don't stack exactly. */
function placement(count: number): { x: number; y: number } {
  const ring = count % 6;
  const angle = (ring / 6) * Math.PI * 2;
  const radius = ring === 0 ? 0 : 0.08;
  return { x: 0.5 + Math.cos(angle) * radius, y: 0.42 + Math.sin(angle) * radius };
}

function addAndSelect(source: StickerSource, size: number): boolean {
  const { poster, update, select } = useEditorStore.getState();
  if (poster.stickers.length >= POSTER_LIMITS.stickers) return false;
  const sticker: Sticker = {
    id: newLocalId(),
    source,
    ...placement(poster.stickers.length),
    size,
    rotation: 0,
  };
  update((p) => addSticker(p, sticker));
  select({ kind: 'sticker', id: sticker.id });
  return true;
}

export function StickerThumb({
  source,
  flipX = false,
  className,
}: {
  source: StickerSource;
  /** Mirrored, as the sticker is on the poster. */
  flipX?: boolean;
  className?: string | undefined;
}) {
  const url = useAssetUrl(source.kind === 'upload' ? source.assetId : null);
  const src = source.kind === 'builtin' ? builtinStickerUrl(source.id) : url;
  return (
    <span className={cx(styles.stickerThumb, className)}>
      {src ? (
        // A same-origin static file or a blob: URL of an image we re-encoded.
        // eslint-disable-next-line nextjs/no-img-element
        <img
          src={src}
          alt=""
          draggable={false}
          style={flipX ? { transform: 'scaleX(-1)' } : undefined}
        />
      ) : (
        <Icon name="image" size={18} />
      )}
    </span>
  );
}

export function stickerName(source: StickerSource): string {
  return source.kind === 'builtin' ? builtinLabel(source.id) : 'Your image';
}

export function StickersStep() {
  const stickers = useEditorStore((s) => s.poster.stickers);
  const selection = useEditorStore((s) => s.selection);
  const select = useEditorStore((s) => s.select);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputId = useId();
  const full = stickers.length >= POSTER_LIMITS.stickers;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const image = await cleanUpload(file);
      const asset = await putAsset(image);
      const { mime, width, height } = image;
      addAndSelect({ kind: 'upload', assetId: asset.id, mime, width, height }, 0.2);
    } catch (caught) {
      setError(caught instanceof UploadError ? caught.message : storageErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  // Drag and drop onto the zone: a pointer shortcut for the file input inside it.
  const zone = useRef<HTMLLabelElement>(null);
  const uploadRef = useRef(upload);
  useEffect(() => {
    uploadRef.current = upload;
  });
  useEffect(() => {
    const element = zone.current;
    if (!element) return undefined;
    const over = (event: DragEvent) => {
      event.preventDefault();
      setDragging(true);
    };
    const leave = () => setDragging(false);
    const drop = (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      void uploadRef.current(event.dataTransfer?.files[0]);
    };
    element.addEventListener('dragover', over);
    element.addEventListener('dragleave', leave);
    element.addEventListener('drop', drop);
    return () => {
      element.removeEventListener('dragover', over);
      element.removeEventListener('dragleave', leave);
      element.removeEventListener('drop', drop);
    };
  }, []);

  return (
    <>
      <Section title="Built-in stickers" description="Click one to place it on the poster.">
        <ul className={styles.stickerGrid} aria-label="Built-in stickers">
          {BUILTIN_STICKERS.map((sticker) => (
            <li key={sticker.id}>
              <button
                type="button"
                className={styles.stickerButton}
                disabled={full}
                onClick={() => addAndSelect({ kind: 'builtin', id: sticker.id }, 0.12)}
                aria-label={`Add ${sticker.label} sticker`}
                title={sticker.label}
              >
                {/* eslint-disable-next-line nextjs/no-img-element */}
                <img
                  src={builtinStickerUrl(sticker.id)}
                  alt=""
                  width={36}
                  height={36}
                  draggable={false}
                />
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Your images">
        <label
          ref={zone}
          htmlFor={inputId}
          className={cx(
            styles.dropzone,
            dragging && styles.dropzoneActive,
            busy && styles.dropzoneBusy,
          )}
        >
          <Icon
            name={busy ? 'spinner' : 'image'}
            size={22}
            className={busy ? styles.spin : undefined}
          />
          <span className={styles.dropTitle}>{busy ? 'Checking image…' : 'Upload an image'}</span>
          <span className={styles.dropHint}>
            PNG, JPEG or WebP · up to {Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB and{' '}
            {MAX_UPLOAD_DIMENSION.toLocaleString('en')} px
          </span>
          <input
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className={styles.visuallyHidden}
            disabled={busy || full}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void upload(file);
            }}
            data-testid="sticker-upload-input"
          />
        </label>
        {error ? (
          <p className={styles.inlineError} role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </p>
        ) : null}
      </Section>

      <Section title={`On this poster · ${stickers.length}`}>
        {stickers.length === 0 ? (
          <p className={styles.muted}>No stickers yet.</p>
        ) : (
          <ul className={styles.list} aria-label="Stickers on this poster">
            {stickers
              .map((sticker, index) => ({ sticker, index }))
              .toReversed()
              .map(({ sticker, index }) => {
                const selected = selection?.kind === 'sticker' && selection.id === sticker.id;
                return (
                  <li key={sticker.id}>
                    <button
                      type="button"
                      className={cx(styles.stickerRow, selected && styles.rowSelected)}
                      aria-pressed={selected}
                      onClick={() => select({ kind: 'sticker', id: sticker.id })}
                    >
                      <StickerThumb source={sticker.source} flipX={sticker.flipX === true} />
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>{stickerName(sticker.source)}</span>
                        <span className={styles.rowDetail}>
                          Layer {index + 1} · {Math.round(sticker.size * 100)}% wide
                          {sticker.rotation ? ` · ${sticker.rotation}°` : ''}
                          {sticker.flipX === true ? ' · flipped' : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
        )}
      </Section>
    </>
  );
}
