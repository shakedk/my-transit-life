'use client';
// Stickers over the poster (frame and map). Built-in stickers are our own SVG files drawn with an
// <img> (never inlined); uploads are blob: URLs of images the editor already checked and decoded.
// When interactive, a sticker can be dragged; the selected one shows a resize handle (corner) and
// a rotate handle (top). The keyboard works too (sticker-math.ts stickerKey). Gestures preview
// locally and report once with onStickerChange when they end: the document is never edited here.

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Sticker } from '@/domain/poster';
import { builtinStickerUrl } from '@/domain/stickers';
import {
  isSafeImageUrl,
  moveSticker,
  resizeSticker,
  rotateSticker,
  stickerKey,
} from './sticker-math';
import styles from './Stickers.module.css';
import type { PosterSelection } from './types';

export interface StickersProps {
  stickers: readonly Sticker[];
  /** The poster's size in CSS pixels. */
  width: number;
  height: number;
  /** Uploaded stickers' images by asset id: blob: URLs (anything else is ignored). */
  images?: Readonly<Record<string, string>> | undefined;
  interactive: boolean;
  selectedId: string | null;
  onSelect?: ((selection: PosterSelection | null) => void) | undefined;
  onStickerChange?: ((sticker: Sticker) => void) | undefined;
}

type Mode = 'move' | 'resize' | 'rotate';

interface Gesture {
  mode: Mode;
  pointerId: number;
  start: [number, number];
  center: [number, number];
  sticker: Sticker;
}

function imageFor(sticker: Sticker, images: StickersProps['images']): string | null {
  if (sticker.source.kind === 'builtin') return builtinStickerUrl(sticker.source.id);
  const url = images?.[sticker.source.assetId];
  return url && isSafeImageUrl(url) ? url : null;
}

export function Stickers({
  stickers,
  width,
  height,
  images,
  interactive,
  selectedId,
  onSelect,
  onStickerChange,
}: StickersProps) {
  const gesture = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<Sticker | null>(null);

  const begin = (
    event: PointerEvent<HTMLElement>,
    sticker: Sticker,
    mode: Mode,
    frame: HTMLElement | null,
  ) => {
    if (!interactive || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const box = (frame ?? event.currentTarget).getBoundingClientRect();
    gesture.current = {
      mode,
      pointerId: event.pointerId,
      start: [event.clientX, event.clientY],
      center: [box.left + box.width / 2, box.top + box.height / 2],
      sticker,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onSelect?.({ kind: 'sticker', id: sticker.id });
  };

  const move = (event: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    const current: [number, number] = [event.clientX, event.clientY];
    if (g.mode === 'move') {
      setPreview(
        moveSticker(g.sticker, current[0] - g.start[0], current[1] - g.start[1], width, height),
      );
    } else if (g.mode === 'resize') {
      setPreview(resizeSticker(g.sticker, g.center, g.start, current));
    } else {
      setPreview(rotateSticker(g.sticker, g.center, g.start, current, event.shiftKey));
    }
  };

  const end = (event: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (preview && preview.id === g.sticker.id) {
      const changed =
        preview.x !== g.sticker.x ||
        preview.y !== g.sticker.y ||
        preview.size !== g.sticker.size ||
        preview.rotation !== g.sticker.rotation;
      if (changed) onStickerChange?.(preview);
    }
    setPreview(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, sticker: Sticker) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect?.({ kind: 'sticker', id: sticker.id });
      return;
    }
    const next = stickerKey(sticker, event.key, event.shiftKey);
    if (!next) return;
    event.preventDefault();
    onStickerChange?.(next);
  };

  return (
    <div className={styles.layer}>
      {stickers.map((original, index) => {
        const sticker = preview && preview.id === original.id ? preview : original;
        const url = imageFor(sticker, images);
        const selected = interactive && selectedId === sticker.id;
        const aspect =
          sticker.source.kind === 'upload'
            ? `${sticker.source.width} / ${sticker.source.height}`
            : undefined;
        const style = {
          left: `${sticker.x * width}px`,
          top: `${sticker.y * height}px`,
          width: `${sticker.size * width}px`,
          transform: `translate(-50%, -50%) rotate(${sticker.rotation}deg)`,
        };
        // Only the image mirrors (inside the rotated box), so the handles stay where they are.
        const flip = sticker.flipX === true ? 'scaleX(-1)' : undefined;
        const image = url ? (
          // Same-origin SVGs and blob: URLs at a size the poster sets: nothing for next/image to do.
          // oxlint-disable-next-line nextjs/no-img-element -- see above
          <img
            className={styles.image}
            src={url}
            alt=""
            draggable={false}
            style={{ aspectRatio: aspect, transform: flip }}
          />
        ) : (
          <span className={styles.missing} style={{ aspectRatio: aspect ?? '1 / 1' }} />
        );
        if (!interactive) {
          return (
            <div key={sticker.id} className={styles.sticker} style={style} aria-hidden="true">
              {image}
            </div>
          );
        }
        return (
          <button
            type="button"
            key={sticker.id}
            aria-label={`Sticker ${index + 1}: arrows move it, + and - resize, [ and ] rotate`}
            aria-pressed={selected}
            data-sticker-id={sticker.id}
            className={`${styles.sticker} ${styles.interactive}${selected ? ` ${styles.selected}` : ''}`}
            style={style}
            onPointerDown={(e) => begin(e, original, 'move', null)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={(e) => onKeyDown(e, original)}
          >
            {image}
            {selected ? (
              <>
                <span
                  className={`${styles.handle} ${styles.resize}`}
                  aria-hidden="true"
                  onPointerDown={(e) => begin(e, original, 'resize', e.currentTarget.parentElement)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
                <span
                  className={`${styles.handle} ${styles.rotate}`}
                  aria-hidden="true"
                  onPointerDown={(e) => begin(e, original, 'rotate', e.currentTarget.parentElement)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
              </>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
