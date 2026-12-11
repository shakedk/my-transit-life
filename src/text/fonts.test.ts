import { describe, expect, it } from 'vitest';
import { FONT_IDS, FONTS } from '@/domain/fonts';
import { parsePoster } from '@/domain/poster';
import {
  HEBREW_FONT_FAMILY,
  HEBREW_SERIF_FONT_FAMILY,
  hebrewFallbackFor,
  isSerifStack,
  loadFallbackFonts,
  withHebrewFallback,
} from './fonts';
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
    expect(stack.split(',').map((f) => f.trim())[1]).toBe(hebrewFallbackFor(FONTS[id].family));
  });

  it('gives a serif stack Noto Serif Hebrew: Playfair Display, the framed title', () => {
    expect(withHebrewFallback(FONTS['playfair-display'].family)).toBe(
      `'Playfair Display Variable', ${HEBREW_SERIF_FONT_FAMILY}, Georgia, 'Times New Roman', serif`,
    );
    expect(withHebrewFallback("'Some Serif', serif")).toBe(
      `'Some Serif', ${HEBREW_SERIF_FONT_FAMILY}, serif`,
    );
    const once = withHebrewFallback(FONTS['playfair-display'].family);
    expect(withHebrewFallback(once)).toBe(once);
  });

  it('tells serif stacks from sans-serif ones', () => {
    const serif = FONT_IDS.filter((id) => isSerifStack(FONTS[id].family));
    expect(serif).toEqual(['playfair-display']);
    expect(isSerifStack("'Inter Variable', system-ui, sans-serif")).toBe(false);
    expect(isSerifStack("'Bebas Neue'")).toBe(false);
    expect(isSerifStack('Georgia,SERIF')).toBe(true);
    for (const id of FONT_IDS) {
      const expected = id === 'playfair-display' ? HEBREW_SERIF_FONT_FAMILY : HEBREW_FONT_FAMILY;
      expect(withHebrewFallback(FONTS[id].family)).toContain(expected);
    }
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
