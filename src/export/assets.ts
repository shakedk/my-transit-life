// What the export loads before it paints: the poster's fonts (with the glyph subsets its text
// needs) and its stickers' images. Both are the same files the screen uses.

import { builtinStickerUrl } from '@/domain/stickers';
import type { Poster } from '@/domain/poster';
import { graphemes } from '@/poster/fit-frame';
import { clearMeasureCache } from '@/poster/measure';
import { isSafeImageUrl } from '@/poster/sticker-math';
import { fontLoadQueries } from '@/poster/use-fonts';
import { loadFallbackFonts } from '@/text/fonts';
import { raceAbort, sleep } from './abort';
import type { StickerPaint } from './paint-frame';

/** Give up waiting for fonts after this long and paint with what has loaded. */
const FONT_TIMEOUT_MS = 10_000;
/** Characters that pull in the Latin and Latin-extended files, as on screen. */
const SAMPLE = 'Transit Life 0123 ÖöÄäÜüßŁłÉé';

/**
 * Loads every weight of the poster's two fonts, for the characters the poster uses (so scripts
 * beyond Latin load their font files too), then waits for the document's fonts to settle.
 */
export async function loadPosterFonts(
  poster: Poster,
  texts: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const sample = [...new Set(graphemes(SAMPLE + texts.join('')))].join('');
  const queries = [...new Set([poster.fonts.title, poster.fonts.body])].flatMap((id) =>
    fontLoadQueries(id),
  );
  const loads = Promise.all([
    ...queries.map((q) => document.fonts.load(q, sample).catch(() => [])),
    loadFallbackFonts(),
  ]);
  await raceAbort(Promise.race([loads, sleep(FONT_TIMEOUT_MS, signal)]), signal);
  await raceAbort(document.fonts.ready, signal);
  // Widths measured before the fonts arrived were the fallback font's.
  clearMeasureCache();
}

/** Uploaded sticker images by asset id: blob: URLs, or the editor's { url } records. */
export type StickerImages = Readonly<Record<string, string | { url: string }>>;

async function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  await raceAbort(image.decode(), signal);
  return image;
}

/**
 * The poster's stickers, ready to paint, in document order (later ones on top). A sticker whose
 * image is missing or fails to load is left out and reported.
 */
export async function loadStickers(
  poster: Poster,
  images: StickerImages | undefined,
  signal: AbortSignal,
  onWarning: (message: string) => void,
): Promise<StickerPaint[]> {
  const loaded = await Promise.all(
    poster.stickers.map(async (sticker, index): Promise<StickerPaint | null> => {
      let url: string | null = null;
      if (sticker.source.kind === 'builtin') url = builtinStickerUrl(sticker.source.id);
      else {
        const entry = images?.[sticker.source.assetId];
        const candidate = typeof entry === 'string' ? entry : entry?.url;
        // Uploads only as blob: or raster data: URLs (never SVG, never remote).
        url = candidate && isSafeImageUrl(candidate) ? candidate : null;
      }
      if (!url) {
        onWarning(`Sticker ${index + 1} has no image and was left out.`);
        return null;
      }
      try {
        const image = await loadImage(url, signal);
        const aspect =
          sticker.source.kind === 'upload'
            ? sticker.source.height / sticker.source.width
            : image.naturalWidth > 0 && image.naturalHeight > 0
              ? image.naturalHeight / image.naturalWidth
              : 1;
        return {
          image,
          aspect,
          x: sticker.x,
          y: sticker.y,
          size: sticker.size,
          rotation: sticker.rotation,
          flipX: sticker.flipX === true,
        };
      } catch (error) {
        if (signal.aborted) throw error;
        onWarning(`Sticker ${index + 1} could not be loaded and was left out.`);
        return null;
      }
    }),
  );
  return loaded.filter((s): s is StickerPaint => s !== null);
}
