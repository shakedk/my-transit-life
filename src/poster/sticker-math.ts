// Sticker gestures as pure math: moving, resizing and rotating a sticker from pointer positions,
// and the keyboard equivalents. Positions are fractions of the poster (0..1), size a fraction of
// its width, rotation degrees clockwise (src/domain/poster.ts stickerSchema).

import type { Sticker } from '@/domain/poster';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round = (v: number, digits: number): number => Math.round(v * 10 ** digits) / 10 ** digits;

/** Folds an angle into -180..180 (as the schema allows -360..360, this keeps it tidy). */
export function normalizeRotation(deg: number): number {
  const r = ((((deg + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
}

/** Keeps a sticker inside the schema's ranges, rounded so documents stay tidy. */
export function clampSticker(s: Sticker): Sticker {
  return {
    ...s,
    x: round(clamp(s.x, 0, 1), 5),
    y: round(clamp(s.y, 0, 1), 5),
    size: round(clamp(s.size, 0.01, 2), 5),
    rotation: round(normalizeRotation(s.rotation), 2),
  };
}

/** Moves by a pointer delta in CSS pixels on a poster `width` × `height` CSS pixels. */
export function moveSticker(
  s: Sticker,
  dx: number,
  dy: number,
  width: number,
  height: number,
): Sticker {
  return clampSticker({
    ...s,
    x: s.x + dx / Math.max(1, width),
    y: s.y + dy / Math.max(1, height),
  });
}

type Point = readonly [number, number];

/** Scales by how much farther the pointer is from the center than where the drag began. */
export function resizeSticker(s: Sticker, center: Point, start: Point, current: Point): Sticker {
  const d0 = Math.hypot(start[0] - center[0], start[1] - center[1]);
  const d1 = Math.hypot(current[0] - center[0], current[1] - center[1]);
  if (d0 < 1) return s;
  return clampSticker({ ...s, size: s.size * (d1 / d0) });
}

/** Turns by the angle the pointer swept around the center; `snap` rounds to 15°. */
export function rotateSticker(
  s: Sticker,
  center: Point,
  start: Point,
  current: Point,
  snap = false,
): Sticker {
  const a0 = Math.atan2(start[1] - center[1], start[0] - center[0]);
  const a1 = Math.atan2(current[1] - center[1], current[0] - center[0]);
  let rotation = s.rotation + ((a1 - a0) * 180) / Math.PI;
  if (snap) rotation = Math.round(rotation / 15) * 15;
  return clampSticker({ ...s, rotation });
}

/**
 * The keyboard: arrows move (Shift: further), + and - resize, [ and ] rotate (Shift: 15°).
 * Null for any other key.
 */
export function stickerKey(s: Sticker, key: string, shift: boolean): Sticker | null {
  const step = shift ? 0.02 : 0.005;
  switch (key) {
    case 'ArrowLeft':
      return clampSticker({ ...s, x: s.x - step });
    case 'ArrowRight':
      return clampSticker({ ...s, x: s.x + step });
    case 'ArrowUp':
      return clampSticker({ ...s, y: s.y - step });
    case 'ArrowDown':
      return clampSticker({ ...s, y: s.y + step });
    case '+':
    case '=':
      return clampSticker({ ...s, size: s.size * 1.1 });
    case '-':
    case '_':
      return clampSticker({ ...s, size: s.size / 1.1 });
    case '[':
    case '{':
      return clampSticker({ ...s, rotation: s.rotation - (shift ? 15 : 5) });
    case ']':
    case '}':
      return clampSticker({ ...s, rotation: s.rotation + (shift ? 15 : 5) });
    default:
      return null;
  }
}

/** True for a URL we will put in an <img> for an uploaded sticker: blob: or a raster data URL. */
export function isSafeImageUrl(url: string): boolean {
  return url.startsWith('blob:') || /^data:image\/(png|jpeg|webp);base64,/.test(url);
}
