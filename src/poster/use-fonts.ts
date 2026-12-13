'use client';
// Waits until the poster's fonts are loaded, so text is measured and drawn in the right face:
// the frame's line breaks come from canvas measurements, and deck.gl rasterizes label glyphs
// once per font into an atlas it caches. The @fontsource CSS (src/fonts/load-fonts.ts) only
// declares the faces; document.fonts.load fetches the files we need.

import { useEffect, useState } from 'react';
import { FONTS, type FontId } from '@/domain/fonts';
import { loadFallbackFonts } from '@/text/fonts';
import { clearMeasureCache } from './measure';

/** Give up waiting after this long and draw with what we have (fonts are same-origin files). */
const FONT_TIMEOUT_MS = 4000;
/** Characters that pull in the Latin and Latin-extended files (ö, ß, ł …). */
const SAMPLE = 'Transit Life 0123 ÖöÄäÜüßŁłÉé';

/** CSS font shorthands to load for a font: every weight it ships (a variable font: its range). */
export function fontLoadQueries(id: FontId): string[] {
  const { family, weights } = FONTS[id];
  return [...new Set(weights)].map((weight) => `${weight} 64px ${family}`);
}

/** True once every weight of the given fonts has loaded (or the wait timed out). */
export function useFontsReady(ids: readonly FontId[]): boolean {
  const key = [...new Set(ids)].toSorted().join(',');
  const [readyKey, setReadyKey] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const queries = key
      .split(',')
      .filter((id): id is FontId => id in FONTS)
      .flatMap((id) => fontLoadQueries(id));
    const loads = Promise.all([
      ...queries.map((q) => document.fonts.load(q, SAMPLE).catch(() => [])),
      loadFallbackFonts(),
    ]);
    const timeout = new Promise((resolve) => setTimeout(resolve, FONT_TIMEOUT_MS));
    void Promise.race([loads, timeout]).then(() => {
      if (cancelled) return;
      clearMeasureCache();
      setReadyKey(key);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return readyKey === key;
}
