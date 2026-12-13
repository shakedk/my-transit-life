// Sticker rules shared by the editor (which adds and uploads stickers) and the renderer (which
// draws them). Built-in stickers are our own SVG files in public/stickers/<id>.svg, drawn with an
// <img> or drawImage, never inlined. Uploaded stickers are PNG, JPEG or WebP only, checked by
// their magic bytes and decoded to a bitmap; their bytes live in IndexedDB under an asset id.

import { z } from 'zod';

/** A built-in sticker's id: its file name in public/stickers without `.svg`. */
export const builtinStickerIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Not a valid sticker id');
export type BuiltinStickerId = z.infer<typeof builtinStickerIdSchema>;

/** The URL of a built-in sticker's image (same origin; safe because the id is a slug). */
export function builtinStickerUrl(id: BuiltinStickerId): string {
  return `/stickers/${id}.svg`;
}

/** Image types an upload may have. Never SVG: an SVG can carry scripts. */
export const UPLOAD_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const uploadMimeTypeSchema = z.enum(UPLOAD_MIME_TYPES);
export type UploadMimeType = z.infer<typeof uploadMimeTypeSchema>;

/** Largest upload, in bytes. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Largest width or height of an uploaded image, in pixels, after decoding. */
export const MAX_UPLOAD_DIMENSION = 4096;

/**
 * The image type from a file's first bytes (its magic number), or null if it is none we accept.
 * Trust this, never the file name or the browser's `type`.
 */
export function sniffImageType(bytes: Uint8Array): UploadMimeType | null {
  const at = (i: number): number => bytes[i] ?? -1;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => at(i) === b)) return 'image/png';
  // JPEG: FF D8 FF
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  // WebP: "RIFF" <4 bytes size> "WEBP"
  const riff = [0x52, 0x49, 0x46, 0x46];
  const webp = [0x57, 0x45, 0x42, 0x50];
  if (riff.every((b, i) => at(i) === b) && webp.every((b, i) => at(8 + i) === b)) {
    return 'image/webp';
  }
  return null;
}
