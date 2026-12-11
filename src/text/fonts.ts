// A Hebrew fallback for the poster fonts. None of them (Bebas Neue, Inter, …) has Hebrew glyphs,
// so Hebrew used to fall to whatever the system had (and deck.gl's glyph atlas picked its own),
// different on every machine and between the screen and the print. Noto Sans Hebrew (OFL, a
// variable font: every weight from one file) now comes right after the poster font in the label
// and frame font stacks, so Hebrew looks the same everywhere and Latin keeps the poster font.
// A serif stack (Playfair Display, framed's title) gets Noto Serif Hebrew instead, so Hebrew
// under a serif title is serif too.
// src/fonts/load-fonts.ts declares their @font-face; loadFallbackFonts() fetches both Hebrew
// files before labels are rasterized and text is measured, like the poster fonts.

/** The Hebrew fallback's CSS family (@fontsource-variable/noto-sans-hebrew). */
export const HEBREW_FONT_FAMILY = "'Noto Sans Hebrew Variable'";

/** The Hebrew fallback in serif stacks (@fontsource-variable/noto-serif-hebrew). */
export const HEBREW_SERIF_FONT_FAMILY = "'Noto Serif Hebrew Variable'";

/** Hebrew letters (final forms too): loading for them fetches only the Hebrew file. */
const HEBREW_SAMPLE = 'אבגדהוזחטיכךלמםנןסעפףצץקרשת';

/** True for a CSS font stack whose generic family is `serif` (src/domain/fonts.ts). */
export function isSerifStack(family: string): boolean {
  return family.split(',').some((part) => part.trim().toLowerCase() === 'serif');
}

/** The Hebrew fallback for a font stack: serif for a serif stack, else sans. */
export function hebrewFallbackFor(family: string): string {
  return isSerifStack(family) ? HEBREW_SERIF_FONT_FAMILY : HEBREW_FONT_FAMILY;
}

/**
 * A CSS font stack with the Hebrew fallback (hebrewFallbackFor) right after its first family (the
 * poster font): before the generic families, which would otherwise answer for Hebrew with a
 * system font.
 */
export function withHebrewFallback(family: string): string {
  if (family.includes(HEBREW_FONT_FAMILY) || family.includes(HEBREW_SERIF_FONT_FAMILY)) {
    return family;
  }
  const hebrew = hebrewFallbackFor(family);
  const comma = family.indexOf(',');
  if (comma < 0) return `${family}, ${hebrew}`;
  return `${family.slice(0, comma)}, ${hebrew}${family.slice(comma)}`;
}

/** Loads the fallback fonts' files (resolves, never rejects; nothing to do outside a browser). */
export async function loadFallbackFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  await Promise.all(
    [HEBREW_FONT_FAMILY, HEBREW_SERIF_FONT_FAMILY].map((family) =>
      document.fonts.load(`400 64px ${family}`, HEBREW_SAMPLE).catch(() => []),
    ),
  );
}
