// Uploaded sticker images in IndexedDB, by asset id. Only images we re-encoded ourselves
// (stickers/upload.ts) are stored, and each is checked again when read.

import { del, delMany, entries, get, set } from 'idb-keyval';
import { z } from 'zod';
import { localIdSchema, newLocalId } from '@/domain/ids';
import {
  MAX_UPLOAD_DIMENSION,
  sniffImageType,
  uploadMimeTypeSchema,
  type UploadMimeType,
} from '@/domain/stickers';
import type { CleanImage } from '../stickers/upload';
import { assetsStore } from './db';

export interface StoredAsset {
  id: string;
  mime: UploadMimeType;
  width: number;
  height: number;
  bytes: ArrayBuffer;
  /** When it was stored (ms since epoch), so cleanup never removes a brand-new upload. */
  createdAt: number;
}

const storedAssetSchema = z.object({
  id: localIdSchema,
  mime: uploadMimeTypeSchema,
  width: z.number().int().min(1).max(MAX_UPLOAD_DIMENSION),
  height: z.number().int().min(1).max(MAX_UPLOAD_DIMENSION),
  bytes: z.instanceof(ArrayBuffer),
  createdAt: z.number(),
});

/** Stores a clean image under a new asset id and returns the record. */
export async function putAsset(image: CleanImage, id: string = newLocalId()): Promise<StoredAsset> {
  const asset: StoredAsset = { id, ...image, createdAt: Date.now() };
  await set(id, asset, assetsStore());
  return asset;
}

/** An asset by id, or null if it is missing or fails the checks. */
export async function getAsset(id: string): Promise<StoredAsset | null> {
  const parsed = storedAssetSchema.safeParse(await get(id, assetsStore()));
  if (!parsed.success || parsed.data.id !== id) return null;
  const asset = parsed.data;
  // The bytes must still be the type the record says.
  if (sniffImageType(new Uint8Array(asset.bytes)) !== asset.mime) return null;
  return asset;
}

export async function deleteAsset(id: string): Promise<void> {
  await del(id, assetsStore());
}

/**
 * Deletes assets no saved poster uses. Assets younger than `graceMs` stay: an open editor may
 * have just uploaded one and not saved yet, and undo may bring a removed sticker back.
 */
export async function collectUnusedAssets(
  used: ReadonlySet<string>,
  graceMs = 24 * 60 * 60 * 1000,
): Promise<number> {
  const now = Date.now();
  const stale: IDBValidKey[] = [];
  for (const [key, value] of await entries(assetsStore())) {
    if (typeof key !== 'string' || used.has(key)) continue;
    const parsed = storedAssetSchema.safeParse(value);
    if (!parsed.success || now - parsed.data.createdAt > graceMs) stale.push(key);
  }
  if (stale.length > 0) await delMany(stale, assetsStore());
  return stale.length;
}
