// A Hebrew fallback for the poster fonts. None of them (Bebas Neue, Inter, …) has Hebrew glyphs,
// so Hebrew used to fall to whatever the system had (and deck.gl's glyph atlas picked its own),
// different on every machine and between the screen and the print. Noto Sans Hebrew (OFL, a
// variable font: every weight from one file) now comes right after the poster font in the label
// and frame font stacks, so Hebrew looks the same everywhere and Latin keeps the poster font.
// src/fonts/load-fonts.ts declares its @font-face; loadFallbackFonts() fetches the Hebrew file
// before labels are rasterized and text is measured, like the poster fonts.

/** The Hebrew fallback's CSS family (@fontsource-variable/noto-sans-hebrew). */
export const HEBREW_FONT_FAMILY = "'Noto Sans Hebrew Variable'";

/** Hebrew letters (final forms too): loading for them fetches only the Hebrew file. */
const HEBREW_SAMPLE = 'אבגדהוזחטיכךלמםנןסעפףצץקרשת';

/**
 * A CSS font stack with the Hebrew fallback right after its first family (the poster font):
 * before the generic families, which would otherwise answer for Hebrew with a system font.
 */
export function withHebrewFallback(family: string): string {
  if (family.includes(HEBREW_FONT_FAMILY)) return family;
  const comma = family.indexOf(',');
  if (comma < 0) return `${family}, ${HEBREW_FONT_FAMILY}`;
  return `${family.slice(0, comma)}, ${HEBREW_FONT_FAMILY}${family.slice(comma)}`;
}

/** Loads the fallback fonts' files (resolves, never rejects; nothing to do outside a browser). */
export async function loadFallbackFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  await document.fonts.load(`400 64px ${HEBREW_FONT_FAMILY}`, HEBREW_SAMPLE).catch(() => []);
}
