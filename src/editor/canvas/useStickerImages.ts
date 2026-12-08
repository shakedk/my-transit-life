'use client';
// Object URLs for the poster's uploaded sticker images, read from IndexedDB. Built-in stickers
// don't need this (builtinStickerUrl). The URLs are blob: (allowed by the CSP's img-src) and are
// revoked when no longer used.
//
// ADAPTER for agent B: PosterView has no prop for upload images yet. The editor computes
//   stickerImages: Readonly<Record<string, StickerImage>>   (keyed by assetId)
// and the orchestrator can pass it to PosterView once B adds the prop (see PosterCanvas.tsx).

import { useEffect, useMemo, useState } from 'react';
import type { Poster } from '@/domain/poster';
import { getAsset } from '../persistence/assets';

export interface StickerImage {
  /** A blob: URL of the re-encoded PNG/WebP. */
  url: string;
  width: number;
  height: number;
}

export function useStickerImages(poster: Poster): Readonly<Record<string, StickerImage>> {
  const ids = useMemo(() => {
    const set = new Set<string>();
    for (const sticker of poster.stickers) {
      if (sticker.source.kind === 'upload') set.add(sticker.source.assetId);
    }
    return [...set].toSorted().join('|');
  }, [poster.stickers]);

  const [images, setImages] = useState<Record<string, StickerImage>>({});

  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    const wanted = ids ? ids.split('|') : [];
    void Promise.all(
      wanted.map(async (id) => [id, await getAsset(id).catch(() => null)] as const),
    ).then((loaded) => {
      if (cancelled) return;
      const next: Record<string, StickerImage> = {};
      for (const [id, asset] of loaded) {
        if (!asset) continue;
        const url = URL.createObjectURL(new Blob([asset.bytes], { type: asset.mime }));
        created.push(url);
        next[id] = { url, width: asset.width, height: asset.height };
      }
      setImages(next);
    });
    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [ids]);

  return images;
}

/** One uploaded image's URL (for thumbnails in lists), or null while loading or missing. */
export function useAssetUrl(assetId: string | null): string | null {
  const [url, setUrl] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!assetId) return undefined;
    let cancelled = false;
    let created: string | null = null;
    void getAsset(assetId)
      .catch(() => null)
      .then((asset) => {
        if (cancelled || !asset) return;
        created = URL.createObjectURL(new Blob([asset.bytes], { type: asset.mime }));
        setUrl({ id: assetId, url: created });
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [assetId]);
  return url && url.id === assetId ? url.url : null;
}
