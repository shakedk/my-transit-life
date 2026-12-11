'use client';
// Object URLs for the poster's uploaded sticker images, read from IndexedDB. Built-in stickers
// don't need this (builtinStickerUrl). The URLs are blob: (allowed by the CSP's img-src). Each
// image's URL is made once and kept while a sticker uses it: adding or flipping one upload loads
// only that one, and an image is revoked when no sticker uses it any more (or on unmount).

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Poster } from '@/domain/poster';
import { getAsset } from '../persistence/assets';

export interface StickerImage {
  /** A blob: URL of the re-encoded PNG/WebP. */
  url: string;
  width: number;
  height: number;
}

export interface StickerImageState {
  /** The images loaded so far, by asset id (a missing or unreadable asset is left out). */
  images: Readonly<Record<string, StickerImage>>;
  /** True once every image the poster's stickers use has been looked up. */
  ready: boolean;
}

/** The asset ids the poster's upload stickers use, sorted and joined (stable across edits). */
function assetKey(poster: Poster): string {
  const set = new Set<string>();
  for (const sticker of poster.stickers) {
    if (sticker.source.kind === 'upload') set.add(sticker.source.assetId);
  }
  return [...set].toSorted().join('|');
}

export function useStickerImageState(poster: Poster): StickerImageState {
  const ids = useMemo(() => assetKey(poster), [poster]);
  const cache = useRef(new Map<string, StickerImage | null>());
  const [loaded, setLoaded] = useState<{ ids: string; images: Record<string, StickerImage> }>({
    ids: '',
    images: {},
  });

  useEffect(() => {
    let cancelled = false;
    const wanted = new Set(ids ? ids.split('|') : []);
    const known = cache.current;
    for (const [id, image] of known) {
      if (wanted.has(id)) continue;
      if (image) URL.revokeObjectURL(image.url);
      known.delete(id);
    }
    const missing = [...wanted].filter((id) => !known.has(id));
    void Promise.all(
      missing.map(async (id) => [id, await getAsset(id).catch(() => null)] as const),
    ).then((assets) => {
      if (cancelled) return;
      for (const [id, asset] of assets) {
        known.set(
          id,
          asset
            ? {
                url: URL.createObjectURL(new Blob([asset.bytes], { type: asset.mime })),
                width: asset.width,
                height: asset.height,
              }
            : null,
        );
      }
      const images: Record<string, StickerImage> = {};
      for (const [id, image] of known) if (image) images[id] = image;
      setLoaded({ ids, images });
    });
    return () => {
      cancelled = true;
    };
  }, [ids]);

  // Unmounting frees every URL.
  useEffect(() => {
    const known = cache.current;
    return () => {
      for (const image of known.values()) if (image) URL.revokeObjectURL(image.url);
      known.clear();
    };
  }, []);

  return { images: loaded.images, ready: loaded.ids === ids };
}

export function useStickerImages(poster: Poster): Readonly<Record<string, StickerImage>> {
  return useStickerImageState(poster).images;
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
