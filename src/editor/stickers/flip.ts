// Mirroring a sticker. The poster schema has no flip field, so a flip changes the image instead:
// a built-in sticker switches to its mirrored file (<id>-flipped.svg), and an upload is redrawn
// mirrored into a new asset (the old one stays, so undo still works). Renderers need nothing new.
// If the schema later gains `flipX`, only this file changes.

import type { StickerSource } from '@/domain/poster';
import { getAsset, putAsset } from '../persistence/assets';
import { flipBuiltinId } from './builtin';
import { cleanImageBytes, UploadError } from './upload';

/** The mirrored version of a sticker's image. Throws an UploadError if the image is gone. */
export async function flippedSource(source: StickerSource): Promise<StickerSource> {
  if (source.kind === 'builtin') return { kind: 'builtin', id: flipBuiltinId(source.id) };
  const asset = await getAsset(source.assetId);
  if (!asset) throw new UploadError('unreadable');
  const image = await cleanImageBytes(new Uint8Array(asset.bytes), { mirror: true });
  const stored = await putAsset(image);
  return {
    kind: 'upload',
    assetId: stored.id,
    mime: image.mime,
    width: image.width,
    height: image.height,
  };
}
