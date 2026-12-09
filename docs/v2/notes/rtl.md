# Right-to-left text (Hebrew)

The bug: with live Dan data (`o-sv8y-דן`) the Hebrew stop labels on the map were drawn backwards,
on screen and in the export. deck.gl's TextLayer has no bidi support: it draws a string's
characters left to right in the order they are stored. The DOM (route list, legend, title) and
canvas text are laid out by the browser, and they were already right.

## Decisions

- **Reorder only where the renderer has no bidi.** That is only deck.gl's TextLayer (the stop
  labels in `src/map/stop-layers.ts`). The export draws its map with the same layers
  (`createPosterLayers`), so one call site covers both the screen and the print.
  - DOM text: left alone.
  - Canvas 2D `fillText` (the export's frame painter): Chromium applies bidi there.
    `src/text/bidi.browser.test.ts` shows it: logical text drawn with the line's direction is
    pixel-identical to our visual order under a left-to-right override, and reordering canvas text
    a second time reverses it. The painter sets `ctx.direction = 'ltr'` explicitly, which is the
    DOM frame's direction (the page has no `dir`), so a mixed line comes out the same on screen and
    in print. Before, the direction depended on where the canvas sat.
  - SVG (the home page's poster thumbnails): this is browser text too, so it is left alone.
- **`src/text/bidi.ts` `toVisualOrder(text)`** uses bidi-js:
  - It resolves embedding levels with the paragraph direction from the first strong character
    (UAX #9 P2/P3, like `dir="auto"`). A label is its own paragraph.
  - Reordered runs keep each grapheme whole, so niqqud stays on its letter and emoji stay whole.
  - Brackets are mirrored, and bidi controls are removed after use.
  - Each line of a string with `\n` is reordered on its own.
  - Strings with no RTL character return unchanged, with no work and no cache entry.
  - Results are memoized: 2,000 strings, oldest dropped first.
  - The bidi tables are built on first use.
- **Placement measures the string that is drawn.** `placeLabels` gets
  `measure(toVisualOrder(text))`, and the TextLayer gets `getText: toVisualOrder(l.text)`. The
  canvas measurer applies bidi to the visual string again, but it measures the same glyphs, so the
  width is the same apart from kerning (and deck.gl does not kern).
  - `PlacedLabel.text` stays logical. The editor never sees a visual-order string.
- **Anchors need no change.** On a visual string, deck.gl's `start` is the left edge and `end` is
  the right edge, whatever the script, and the collision box is built from the same edges and the
  measured width. A label right of its dot starts beside the dot. A label left of its dot ends
  beside the dot (in Hebrew, that is where reading starts). Both keep the usual gap.
  - The screenshots show `תחנה מרכזית (קומה 6)` (left, `end`) and `ת.רק"ל הקוממיות/דרך בגין`
    (right, `start`) clear of their dots.
- **RTL labels try the left first (the owner's answer).** A label whose first strong letter is
  RTL (`isRtlText`, like `dir="auto"`) tries left, right, above, below, then the left corners
  first. So Hebrew reads away from the line, as Latin does on the right. LTR labels are
  unchanged. `10-בת ים` and `עזריאלי Azrieli` are RTL; `Tel Aviv תל אביב` is LTR.
  - The order lives in `candidateSpots` (`src/map/labels.ts`), which `placeLabels` calls for the
    screen and for the export alike.
  - A near-level line still starts with above and below, then the two sides in reading order.
  - Hand-placed labels keep their own anchor.
- **Font: `@fontsource-variable/noto-sans-hebrew` 5.3.0.** It is OFL, variable (100 to 900 in one
  file) and maintained by Fontsource.
  - Version 5.3.1 is under 5 days old, so the policy rules it out.
  - Rubik and Heebo were the alternatives. Noto is the most neutral beside Inter, Barlow and the
    other poster faces.
- **Where the font goes in the stack.** `withHebrewFallback(family)` (`src/text/fonts.ts`) puts it
  right after the poster font, before `system-ui, sans-serif`. Otherwise a system font with Hebrew
  (DejaVu on Linux, for example) would answer first, and Hebrew would differ by machine. Latin keeps
  the poster font. It is applied at two call sites:
  - `labelStyleFor` (`src/map/layers.ts`): the labels, which the deck atlas and the measurer read.
  - `computeFrame` (`src/poster/compute-frame.ts`): the frame, which the DOM frame, the measurer
    and the export painter read.
  - `src/domain/fonts.ts` is unchanged: it belongs to the orchestrator and is being edited on `v2`.
- **Loading.** `src/fonts/load-fonts.ts` imports the package's CSS. `loadFallbackFonts()` fetches
  only the Hebrew file (12 KB), for Hebrew sample letters:
  - on screen, in `useFontsReady`, before PosterView gives the label layer a style;
  - in the export, in `loadPosterFonts`.

  It always loads, even for posters with no Hebrew: one small cached file is simpler than tracking
  which texts need it. The package's Latin and extended-Latin faces load only when a character
  is missing from the poster font. Noto then replaces `system-ui` for it, which is consistent too.

- **Arabic** is reordered but not shaped (see Tech debt).

## Tech debt

- TECH-DEBT.md is not on this base, so the item lives here. Arabic (and Syriac, N'Ko) on deck.gl
  labels needs glyph shaping. Letters must join their neighbours, and deck.gl draws each
  character alone, so Arabic labels come out in isolated forms in the right order. A fix would
  shape before the TextLayer (Arabic presentation forms or HarfBuzz) and add an Arabic font.

## Questions for the owner

- Answered: automatic RTL labels try the left of the line first (see Decisions).

## Tests

- `src/map/labels-rtl.test.ts` (Node) covers each order:
  - LTR: right, left, above, below;
  - RTL: left, right, above, below;
  - level lines;
  - direction from the first strong letter;
  - Hebrew and English on one line;
  - Hebrew falling back to the right at the map's edge;
  - hand-placed anchors.
- `src/text/bidi.test.ts` (Node) covers:
  - pure Hebrew;
  - Hebrew with numbers (`10-בת ים`);
  - Hebrew with Latin, in both base directions;
  - brackets, quotes and slashes (`ת.רק"ל הקוממיות/דרך בגין`);
  - niqqud and emoji;
  - controls and lines;
  - English unchanged and not cached;
  - the cache bound.
- `src/text/bidi.browser.test.ts` (Chromium) checks our order against Chromium's own bidi,
  pixel for pixel, and that canvas text must not be reordered.
- `src/text/rtl-poster.browser.test.tsx` (Chromium, plain background) uses the poster fixture
  `src/text/testing/hebrew-poster.ts`. It is not a shared fixture. The test checks that:
  - the labels TextLayer gets visual order, and the expected strings are spelled out;
  - Latin labels are untouched;
  - the Hebrew font loads first;
  - the DOM title stays logical, in Noto Sans Hebrew;
  - an A4 PNG export completes with no warnings.

  It is a browser test, not e2e, because e2e cannot read deck.gl layer props. `exportPoster` runs
  in the browser test with no network.

- `src/text/fonts.test.ts` checks the stack order and that the fixture parses.
- Before and after screenshots of the screen and of an A4 150 dpi export are in the orchestrator's
  scratchpad, `screens/rtl/` (`before-*.png`, `after-*.png`, and `after-left-first-*.png` with
  the left-first order).

## For the merge

- New module: `src/text/`. It is pure apart from `document.fonts` in `loadFallbackFonts`, and it
  imports only `bidi-js`. `map`, `poster` and `export` import it. Please add it to
  ARCHITECTURE.md §2 and §3.
- One-line call-site changes:
  - `src/map/stop-layers.ts`: getText and measure;
  - `src/map/labels.ts`: `candidateSpots(…, rtl)` and its two callers;
  - `src/map/layers.ts`: label family;
  - `src/poster/compute-frame.ts`: frame family;
  - `src/poster/use-fonts.ts` and `src/export/assets.ts`: load the fallback;
  - `src/export/paint-frame.ts`: `direction`;
  - `src/fonts/load-fonts.ts`: CSS import, placed after Inter, away from `v2`'s appended Playfair
    line;
  - `vitest.config.ts`: `bidi-js` in `optimizeDeps`.
- `v2`'s new `playfair-display` font goes through `withHebrewFallback` like the others. That puts
  sans-serif Hebrew under a serif title. Noto Serif Hebrew would be the matching fallback if the
  owner wants it.
- Not changed: the editor's font picker previews and the home page thumbnail's SVG title still use
  `FONTS[id].family` (system Hebrew there). They are UI and not the poster, so they are left to the
  editor's owner.
