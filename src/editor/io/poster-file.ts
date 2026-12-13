// Poster files: export a poster (plus its uploaded images, as base64) to a .json file, and read
// one back. Reading is careful: a size cap before reading, JSON.parse in a try, then
// parsePosterFile() (the schema, with its own caps), and every image is checked, decoded and
// re-encoded like a fresh upload before anything reaches the editor or IndexedDB.

import { z } from 'zod';
import { newLocalId } from '@/domain/ids';
import {
  parsePosterFile,
  POSTER_SCHEMA_VERSION,
  type ParseResult,
  type Poster,
  type PosterFile,
  type Sticker,
} from '@/domain/poster';
import type { UploadMimeType } from '@/domain/stickers';
import type { StoredAsset } from '../persistence/assets';
import type { CleanImage } from '../stickers/upload';

/** Largest poster file we read: routes with many points, plus a few images. */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

// --- base64 (chunked, so large images don't overflow the call stack) ---------------------------

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Decodes base64, or null if it isn't valid base64. */
export function fromBase64(text: string): Uint8Array | null {
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

// --- Export ------------------------------------------------------------------------------------

/** The file for a poster, with the images its stickers use (missing ones are left out). */
export async function buildPosterFile(
  poster: Poster,
  loadAsset: (id: string) => Promise<StoredAsset | null>,
): Promise<PosterFile> {
  const ids = new Set<string>();
  for (const sticker of poster.stickers) {
    if (sticker.source.kind === 'upload') ids.add(sticker.source.assetId);
  }
  const loaded = await Promise.all([...ids].map((id) => loadAsset(id)));
  const assets: PosterFile['assets'] = [];
  for (const asset of loaded) {
    if (asset) {
      assets.push({
        id: asset.id,
        mime: asset.mime,
        base64: toBase64(new Uint8Array(asset.bytes)),
      });
    }
  }
  return { format: 'transit-life-poster', poster, assets };
}

/** A file name from the poster's name: "berlin-u-bahn.transit-life.json". */
export function posterFileName(poster: Poster): string {
  const slug = (poster.name || poster.text.title)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'poster'}.transit-life.json`;
}

/** Starts a download of the file in the browser. */
export function downloadPosterFile(file: PosterFile, name: string): void {
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before the URL goes away.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// --- Import ------------------------------------------------------------------------------------

/** Just enough of a file to see which version made it. */
const versionSchema = z.object({ poster: z.object({ schemaVersion: z.number() }) });

/** Reads and checks a poster file (size, JSON, schema). Images are not checked yet. */
export async function readPosterFile(file: Blob): Promise<ParseResult<PosterFile>> {
  if (file.size === 0) return { ok: false, error: 'That file is empty.' };
  if (file.size > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: `That file is too big to be a poster (over ${MAX_IMPORT_BYTES / (1024 * 1024)} MB).`,
    };
  }
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return { ok: false, error: 'That file is not a Transit Life poster (it is not valid JSON).' };
  }
  const parsed = parsePosterFile(data);
  const version = versionSchema.safeParse(data);
  if (!parsed.ok && version.success && version.data.poster.schemaVersion > POSTER_SCHEMA_VERSION) {
    return { ok: false, error: 'This poster was made by a newer version of Transit Life.' };
  }
  return parsed;
}

/** Where an imported image was stored, and what it became after re-encoding. */
export interface StoredImageRef {
  id: string;
  mime: UploadMimeType;
  width: number;
  height: number;
}

export interface ImportDeps {
  /** Checks, decodes and re-encodes image bytes (stickers/upload.ts cleanImageBytes). */
  cleanImage: (bytes: Uint8Array) => Promise<CleanImage>;
  /** Stores a clean image under a new id (persistence/assets.ts putAsset). */
  storeImage: (image: CleanImage) => Promise<StoredImageRef>;
}

export interface ImportedPoster {
  poster: Poster;
  /** Things the user should know (images that were dropped). */
  warnings: string[];
}

/**
 * Turns a checked file into a new poster: a new id (an import never overwrites a saved poster),
 * every image cleaned and stored under a new asset id, and stickers whose image is missing or
 * bad dropped with a warning.
 */
export async function importPosterFile(
  file: PosterFile,
  deps: ImportDeps,
  now = new Date(),
): Promise<ImportedPoster> {
  const newIds = new Map<string, StoredImageRef>();
  let badImages = 0;
  for (const asset of file.assets) {
    if (newIds.has(asset.id)) continue;
    const bytes = fromBase64(asset.base64);
    if (!bytes) {
      badImages++;
      continue;
    }
    try {
      // One image at a time: decoding them all at once could take a lot of memory.
      // eslint-disable-next-line no-await-in-loop
      newIds.set(asset.id, await deps.storeImage(await deps.cleanImage(bytes)));
    } catch {
      badImages++;
    }
  }

  const stickers: Sticker[] = [];
  let dropped = 0;
  for (const sticker of file.poster.stickers) {
    if (sticker.source.kind === 'builtin') {
      stickers.push(sticker);
      continue;
    }
    const stored = newIds.get(sticker.source.assetId);
    if (stored) {
      const { id: assetId, mime, width, height } = stored;
      stickers.push({ ...sticker, source: { kind: 'upload', assetId, mime, width, height } });
    } else {
      dropped++;
    }
  }

  const warnings: string[] = [];
  if (dropped > 0) {
    warnings.push(
      dropped === 1
        ? 'One sticker was left out: its image was missing or could not be read.'
        : `${dropped} stickers were left out: their images were missing or could not be read.`,
    );
  } else if (badImages > 0) {
    warnings.push('Some images in the file could not be read and were skipped.');
  }

  const stamp = now.toISOString();
  return {
    poster: { ...file.poster, id: newLocalId(), stickers, updatedAt: stamp },
    warnings,
  };
}
