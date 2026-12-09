import { describe, expect, it } from 'vitest';
import { FONT_IDS, FONTS } from '@/domain/fonts';
import { parsePoster } from '@/domain/poster';
import { HEBREW_FONT_FAMILY, loadFallbackFonts, withHebrewFallback } from './fonts';
import { hebrewPoster } from './testing/hebrew-poster';

describe('withHebrewFallback', () => {
  it('puts the Hebrew font right after the poster font, before the generic families', () => {
    expect(withHebrewFallback("'Inter Variable', system-ui, sans-serif")).toBe(
      `'Inter Variable', ${HEBREW_FONT_FAMILY}, system-ui, sans-serif`,
    );
  });

  it('appends it to a single family and adds it only once', () => {
    expect(withHebrewFallback("'Bebas Neue'")).toBe(`'Bebas Neue', ${HEBREW_FONT_FAMILY}`);
    const once = withHebrewFallback(FONTS.inter.family);
    expect(withHebrewFallback(once)).toBe(once);
  });

  it.each(FONT_IDS.map((id) => [id]))('keeps %s first', (id) => {
    const stack = withHebrewFallback(FONTS[id].family);
    expect(stack.startsWith(FONTS[id].family.split(',')[0] ?? '')).toBe(true);
    expect(stack.split(',').map((f) => f.trim())[1]).toBe(HEBREW_FONT_FAMILY);
  });
});

describe('loadFallbackFonts', () => {
  it('does nothing outside a browser', async () => {
    await expect(loadFallbackFonts()).resolves.toBeUndefined();
  });
});

describe('the Hebrew test poster', () => {
  it('is a valid poster document', () => {
    const result = parsePoster(hebrewPoster());
    expect(result.ok ? 'ok' : result.error).toBe('ok');
  });
});
