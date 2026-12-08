// Uploaded sticker images. The rules (BRIEF.md, security): PNG, JPEG or WebP only, recognized by
// their magic bytes (never the file name or the browser's type); at most MAX_UPLOAD_BYTES and
// MAX_UPLOAD_DIMENSION pixels a side, checked from the header before decoding; then decoded to a
// bitmap and drawn onto a fresh canvas, so what we keep is pixels we encoded ourselves, never
// the user's bytes. SVG is never accepted.

import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_DIMENSION,
  sniffImageType,
  type UploadMimeType,
} from '@/domain/stickers';
import { readImageSize } from './image-header';

export const UPLOAD_PROBLEMS = [
  'empty',
  'too-big',
  'not-an-image',
  'unreadable',
  'too-many-pixels',
] as const;
export type UploadProblem = (typeof UPLOAD_PROBLEMS)[number];

const MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

/** What to tell the user for each problem. */
export const UPLOAD_MESSAGES: Readonly<Record<UploadProblem, string>> = {
  empty: 'That file is empty.',
  'too-big': `That image is too big. Stickers can be up to ${MB} MB.`,
  'not-an-image': 'Stickers must be PNG, JPEG or WebP images.',
  unreadable: 'That image could not be read. It may be damaged.',
  'too-many-pixels': `That image is too large. Stickers can be up to ${MAX_UPLOAD_DIMENSION} pixels on a side.`,
};

export class UploadError extends Error {
  readonly problem: UploadProblem;
  constructor(problem: UploadProblem) {
    super(UPLOAD_MESSAGES[problem]);
    this.name = 'UploadError';
    this.problem = problem;
  }
}

export interface CheckedHeader {
  mime: UploadMimeType;
  width: number;
  height: number;
}

/**
 * Checks an upload's bytes before decoding: size, magic bytes, and the pixel size in the header.
 * Throws an UploadError. Pure, so it runs in Node tests.
 */
export function checkUploadBytes(bytes: Uint8Array): CheckedHeader {
  if (bytes.length === 0) throw new UploadError('empty');
  if (bytes.length > MAX_UPLOAD_BYTES) throw new UploadError('too-big');
  const mime = sniffImageType(bytes);
  if (!mime) throw new UploadError('not-an-image');
  const size = readImageSize(bytes, mime);
  if (!size) throw new UploadError('unreadable');
  if (size.width > MAX_UPLOAD_DIMENSION || size.height > MAX_UPLOAD_DIMENSION) {
    throw new UploadError('too-many-pixels');
  }
  return { mime, ...size };
}

/** Longest side we keep. A sticker 15% of an A0 poster's width at 300 dpi is about 1,500 px. */
export const STICKER_MAX_SIDE = 2048;

/** An image we decoded and encoded again ourselves: safe to store and draw. */
export interface CleanImage {
  mime: UploadMimeType;
  width: number;
  height: number;
  bytes: ArrayBuffer;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function canvasBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if (canvas instanceof HTMLCanvasElement) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), type, quality);
    });
  }
  return canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
}

/**
 * Draws a decoded bitmap onto a new canvas (scaled to STICKER_MAX_SIDE, optionally mirrored) and
 * encodes it: PNG, or WebP when the PNG would be over the size cap.
 */
async function encode(bitmap: ImageBitmap, mirror: boolean): Promise<CleanImage> {
  const scale = Math.min(1, STICKER_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = makeCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new UploadError('unreadable');
  if (mirror) {
    context.translate(width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  let blob = await canvasBlob(canvas, 'image/png');
  let mime: UploadMimeType = 'image/png';
  if (blob.size > MAX_UPLOAD_BYTES) {
    blob = await canvasBlob(canvas, 'image/webp', 0.9);
    mime = 'image/webp';
  }
  if (blob.size > MAX_UPLOAD_BYTES) throw new UploadError('too-big');
  const bytes = await blob.arrayBuffer();
  // What we encoded must itself pass the check (a browser could fall back to another format).
  const header = checkUploadBytes(new Uint8Array(bytes));
  if (header.mime !== mime) throw new UploadError('unreadable');
  return { mime, width, height, bytes };
}

async function decode(bytes: Uint8Array, header: CheckedHeader): Promise<ImageBitmap> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: header.mime }));
  } catch {
    throw new UploadError('unreadable');
  }
  if (bitmap.width > MAX_UPLOAD_DIMENSION || bitmap.height > MAX_UPLOAD_DIMENSION) {
    bitmap.close();
    throw new UploadError('too-many-pixels');
  }
  return bitmap;
}

/** Checks, decodes and re-encodes raw image bytes. Throws an UploadError. */
export async function cleanImageBytes(
  bytes: Uint8Array,
  options: { mirror?: boolean } = {},
): Promise<CleanImage> {
  const header = checkUploadBytes(bytes);
  const bitmap = await decode(bytes, header);
  try {
    return await encode(bitmap, options.mirror ?? false);
  } finally {
    bitmap.close();
  }
}

/** Checks and cleans a file the user picked or dropped. Throws an UploadError. */
export async function cleanUpload(file: Blob): Promise<CleanImage> {
  // Size first, so a huge file is never read into memory.
  if (file.size === 0) throw new UploadError('empty');
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError('too-big');
  return cleanImageBytes(new Uint8Array(await file.arrayBuffer()));
}
