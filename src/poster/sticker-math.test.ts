import { describe, expect, it } from 'vitest';
import { stickerSchema, type Sticker } from '@/domain/poster';
import {
  clampSticker,
  isSafeImageUrl,
  moveSticker,
  normalizeRotation,
  resizeSticker,
  rotateSticker,
  stickerKey,
} from './sticker-math';

const sticker: Sticker = {
  id: 's1',
  source: { kind: 'builtin', id: 'star' },
  x: 0.5,
  y: 0.5,
  size: 0.2,
  rotation: 0,
};

describe('clampSticker', () => {
  it('keeps every value inside the schema', () => {
    const wild = clampSticker({ ...sticker, x: -3, y: 9, size: 50, rotation: 725 });
    expect(stickerSchema.safeParse(wild).success).toBe(true);
    expect(wild).toMatchObject({ x: 0, y: 1, size: 2, rotation: 5 });
    expect(clampSticker({ ...sticker, size: 0 }).size).toBe(0.01);
  });

  it('folds rotation into -180..180', () => {
    expect(normalizeRotation(270)).toBe(-90);
    expect(normalizeRotation(-180)).toBe(180);
  });
});

describe('gestures', () => {
  it('moves by a pixel delta as a fraction of the poster', () => {
    const moved = moveSticker(sticker, 100, -50, 1000, 1000);
    expect(moved.x).toBeCloseTo(0.6);
    expect(moved.y).toBeCloseTo(0.45);
    expect(moveSticker(sticker, 10, 10, 0, 0).x).toBe(1);
  });

  it('resizes by the pointer distance from the center', () => {
    expect(resizeSticker(sticker, [0, 0], [10, 0], [20, 0]).size).toBeCloseTo(0.4);
    // A drag that starts on the center changes nothing.
    expect(resizeSticker(sticker, [0, 0], [0, 0], [50, 0])).toBe(sticker);
  });

  it('rotates by the angle swept, snapping to 15° on request', () => {
    expect(rotateSticker(sticker, [0, 0], [10, 0], [0, 10]).rotation).toBeCloseTo(90);
    expect(rotateSticker(sticker, [0, 0], [10, 0], [10, 2], true).rotation).toBe(15);
  });
});

describe('stickerKey', () => {
  it('moves, resizes and rotates from the keyboard', () => {
    expect(stickerKey(sticker, 'ArrowRight', false)?.x).toBeCloseTo(0.505);
    expect(stickerKey(sticker, 'ArrowUp', true)?.y).toBeCloseTo(0.48);
    expect(stickerKey(sticker, '+', false)?.size).toBeCloseTo(0.22);
    expect(stickerKey(sticker, '-', false)?.size).toBeCloseTo(0.2 / 1.1, 4);
    expect(stickerKey(sticker, ']', true)?.rotation).toBe(15);
    expect(stickerKey(sticker, '[', false)?.rotation).toBe(-5);
    expect(stickerKey(sticker, 'a', false)).toBeNull();
  });
});

describe('isSafeImageUrl', () => {
  it('accepts blob: and raster data URLs only', () => {
    expect(isSafeImageUrl('blob:http://localhost/123')).toBe(true);
    expect(isSafeImageUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeImageUrl('https://example.com/x.png')).toBe(false);
  });
});
