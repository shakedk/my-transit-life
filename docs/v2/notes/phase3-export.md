# Phase 3 · export: notes

The export agent owns `src/export/` and `e2e/export.spec.ts`; it also added `src/app/dev/export/`
(a thin route for the `/dev/export` test page, like `/dev/poster`) and one additive option in
`src/map/`. The full report is in the scratchpad `reports/phase3-export.md`.

## Decisions

One line each, with why.

- **Follow the research plan** (`reports/export-research.md`): tiled offscreen map, frame painted on
  canvas from the layout spec, bands streamed to a deflate encoder, PNG via IDAT chunks, PDF image
  at the exact page size. Measured: it holds up to A0 at 300 dpi in headless Chromium.
- **Whole-number pixel ratio.** The poster is drawn `cssWidth = width / ratio` CSS px wide with
  `ratio = round(width / 1000)` (A4 300 dpi: 2, A0 300 dpi: 10). Why: luma.gl sizes the drawing
  buffer as `floor(css × ratio)`; with a whole ratio and whole CSS tile sizes every tile is exactly
  the planned pixels, so tiles meet on whole pixels. Lanes, widths and labels scale with poster
  units, so the geometry in meters is the preview's (braid report §7).
- **One tile size per export, one Deck, one zoom.** Tiles only move the center, so BraidLayer
  computes the lanes once (pan never recomputes) and every tile agrees. Labels are placed in the
  whole map's frame (`labelFrame`), not per tile.
- **Tiles are a grid anchored at the poster's top-left; bands are its rows across the whole
  poster.** Each tile renders `inner + 2 × overlap` (8 CSS px plain, 32 CSS px street maps) and
  copies its middle, clipped to the map. Why: no tile is rendered twice, and a band needs no other
  band's tiles.
- **Each band is painted with 64 spare rows above and below, thrown away.** Why: canvas
  anti-aliasing of a glyph cut by the canvas edge differed between two bands (up to 36 levels on
  the Swiss layout's badge digit). Now a 512-px-tile export matches a one-tile export except for 8
  isolated map pixels (8.7 MP); at ratio 1 (the e2e case) it is bit-identical.
- **"Loaded" means**: braid answered (`onBraidResult`), every layer `isLoaded` (PosterBraidLayer's
  override waits for braid), deck's layer manager has no pending update (a small `Deck` subclass
  reads it; it is protected), for two frames in a row; then `redraw()` and copy in the same task.
  The street map waits for MapLibre's `idle` after each `jumpTo` (30 s cap per tile).
- **The export's street map lives in `src/export/basemap.ts`, not in `src/map/tiled-basemap.ts`.**
  It reuses the map's exported helpers (`openFreeMapStyleUrl`, `basemapTone`, `posterizeStyle`)
  and mirrors its options, adding `pixelRatio`, `maxCanvasSize`, `preserveDrawingBuffer` and the
  idle wait. Why: the map module is being polished by another agent right now; this avoided a
  merge conflict. Cost: keep the two in step (see Questions).
- **Mapbox has no pixel-ratio option**, so for the export's Mapbox map only, `window.
  devicePixelRatio` reports the export's ratio while that map exists (restored after). The Mapbox
  wordmark is read from Mapbox's own stylesheet (the logo control's data: SVG) and painted at the
  map's bottom left, 22 mm or 5 % of the paper's width. Untested: the token is revoked.
- **Circle markers are drawn hard-edged when ratio ≥ 3** (new optional `sharpEdges` on
  `PosterBraidLayer` / `createPosterLayers`, default off). Why: deck.gl anti-aliases scatterplot
  edges over 1 CSS px, which at ratio 10 is a 10-device-pixel blur around every stop dot. Lines and
  labels were already sharp. A 1-device-px step at 300 dpi is 0.085 mm: invisible.
- **One zlib stream for both formats.** Rows are PNG-filtered (adaptive: None/Sub/Up/Average/Paeth,
  libpng's minimum-sum heuristic) and deflated by fflate in a worker; the PNG wraps the stream in
  IDAT chunks, the PDF uses the same bytes as a `/FlateDecode` image with `/Predictor 15`. The e2e
  checks that the PDF's image decodes to exactly the PNG's pixels.
- **fflate 0.8.3** added as a direct dependency (it was already in the tree via @cantoo/pdf-lib and
  Vitest). 0.8.4 (2026-12-07) is too new for the 5-day rule.
- **The PDF's title is raster, with an invisible text layer** (Helvetica, text render mode 3,
  stretched with `Tz` to the poster font's width; characters Helvetica cannot encode become `?`;
  the document Title metadata keeps the full Unicode title). Why: true vector text needs font
  embedding, the poster fonts are variable fonts, and pdf-lib's font kit (`@pdf-lib/fontkit`,
  unmaintained since 2020) cannot instance a variable font at a weight; that package would also
  break the "no abandoned packages" rule. At 150–300 dpi the raster title prints sharp.
- **PNG metadata**: `pHYs` (the DPI), iTXt Title, Software and Copyright (the poster's credits).
  **PDF metadata**: Title, Subject (credits), Creator, Producer, Keywords, dates, language.
- **DPI defaults**: A4–A2 300; A1 300 (200 on low-memory devices); A0 200 (150 on low-memory). The
  dialog offers 150 / 200 / 300; the API takes 36–600.
- **Limits**: measured once per page (`limits.ts`): the longest 2D canvas side (a 1-px-tall canvas
  is drawn and read back; cheap), WebGL2's texture/renderbuffer/viewport limits, and "low memory"
  (`navigator.deviceMemory ≤ 4`, or a coarse pointer and no fine one). Canvas area is not probed
  (it would allocate gigabytes): known engine limits are used. Budgets: desktop 160 MP per export
  and 48 MP per band; phones 40 MP and 8 MP, tiles 2048. The DPI is lowered to the highest whole
  DPI that fits, and the dialog and `onWarning` say so ("This browser can make A0 at up to 321 dpi,
  so the file is 321 dpi"). If the band canvas still fails at run time, tiles are halved down to
  256 px before giving up with a "try a lower DPI" error.
- **Paper can differ from the document's**: A sizes share one aspect ratio, so the layout is the
  same; the export sets `layout.paper` on a copy. Orientation stays the document's.
- **The dialog uses the editor's UI primitives** (`@/editor/ui/controls`: Button, IconButton,
  Segmented, Badge) as the task asked. That is a dependency from `src/export` (the dialog only)
  into `src/editor/ui`, the only one; `exportPoster` itself imports no editor code.
- **The dialog loads the export code on demand** (`import('./export-poster')` on Export), so the
  editor bundle does not carry pdf-lib or the worker until someone exports.
- **Download is a link**, not an automatic download: the file is ready after an async export, when
  a programmatic download may be blocked or prompt. The object URL is revoked on the next export
  or when the dialog unmounts.
- **Credits**: the frame's attribution slot (the network's data credit and the map's) is painted
  like every other text; a unit test checks both credits in all four layouts, and the e2e checks
  the credit in the PNG metadata.
- **`/dev/export`** (sample poster, the real dialog, `window.transitLifeExport` for e2e, a built-in
  and an uploaded sticker) is on in every build like `/dev/poster`, `noindex`, and hidden with
  `TRANSIT_LIFE_HIDE_DEV_PAGES=1`.
- **A hidden tab pauses the export** (deck.gl and MapLibre draw on animation frames). The dialog
  says "keep this tab open".

## Questions (with the assumption taken meanwhile)

- **Lane order after edits.** The export's BraidLayer starts a fresh braid session; the editor's
  session has kept lanes stable through incremental edits, which can differ from a cold start.
  Assumption: the export matches what the editor shows after a reload (also a cold start). If the
  owner wants exact parity, the editor could pass braid's result (or a lane order) to the export.
- **Keep `src/export/basemap.ts` and `src/map/tiled-basemap.ts` in step.** Assumption: the map
  agent's current options (labels "places", tones) are final for now. Better later: the map exports
  one `mapLibreOptions(basemap, paper)` both use.
- **Mapbox printing rights.** The export prints the wordmark and "© Mapbox © OpenStreetMap", as
  Mapbox's attribution page asks for static and printed maps. Assumption: personal prints are
  fine; selling prints needs Mapbox's written OK (export research §5). Untested without a token.
- **Vector title in the PDF.** Assumption: not needed for print shops (raster at 300 dpi). If it
  is, it needs static font files per weight (or a maintained font kit) and a new dependency.
- **CMYK / bleed.** Assumption: RGB with no bleed, page = paper. Print shops that ask for 3 mm
  bleed would need a layout change (the map box extends past the trim).
