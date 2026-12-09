# Owner's answers (2026-12-09): the app side

What the schema, editor, map and export do with the owner's morning answers, and the choices
made on the way. One line each, with why. (The data side is another agent's.)

## Schema (answer 17), version 2

- `POSTER_SCHEMA_VERSION` is 2. `migrate()` now runs one step per version (`MIGRATIONS[v]`), so
  later versions add a step instead of a special case.
- `stop.visible` is **optional, missing = shown** (`isStopVisible()`), not a required field with a
  default. Why: `src/data/to-poster.ts` builds `PosterStop`s without it, and a required field
  would break that code's types; optional keeps both branches compiling, so the data side needs
  no change for it.
- v1 → v2: a stop with a `none` dot **and** its label off becomes `visible: false`, `dot: null`
  (the poster's default) and `label.visible: true`; every other stop gets `visible: true`. A
  `none` dot with its label on was a label-only stop and stays one.
- Hiding a stop now only sets `visible: false`: its own dot and label stay as they were.
- `sticker.flipX` is optional (missing = false); the renderer mirrors the image inside the rotated
  box (CSS `scaleX(-1)`; canvas `rotate` then `scale(-1, 1)`), so the handles do not flip.
- v1 mirrored copies stay as they are (`heart-flipped`, mirrored uploads), with `flipX: false`;
  the `-flipped` SVGs stay for them, and no new sticker gets one. `flip.ts` and the upload
  "mirror" option are gone.
- `fontsChosenByUser` on migration: true when the v1 fonts differ from v1's defaults (Bebas Neue
  - Inter). Why: a poster with other fonts had them picked by someone.
- Also optional in v2: `stop.offLine` (answer 8), `text.badgeText` (answer 20).

## Swiss badge (answer 20)

- `text.badgeText`, at most 8 characters, replaces the automatic badge text; blank removes the
  field (automatic again). The Style step's field shows for the Swiss layout only, with the
  automatic text as its placeholder. The export paints it from the same `computeFrame`.

## Layout fonts (answer 11)

- Each `LayoutSpec` has `fonts`: classic and full-bleed Bebas Neue + Inter, Swiss Archivo +
  Inter, framed **Playfair Display** + Inter. Why Playfair: the open set had no serif; it is OFL
  (`@fontsource-variable/playfair-display` 5.3.0, from 2026-07-19: 5.3.1 is under 5 days old).
- The body font stays Inter everywhere: labels must stay legible on the map.
- Any font pick sets `fontsChosenByUser`; the Fonts section then offers "Use them" (the layout's
  fonts), which clears it.

## Stops off the drawn line (answer 8)

- `addRoute(poster, route, stops, offLineStopIds?)` hides and marks (`offLine: true`) new stops
  whose ids the data layer lists in `loadPosterRoute().offLineStopIds` (read defensively in
  `RoutesStep` until the data branch merges). Stops already on the poster are left as they are.
- The Stops step's note counts stops with `offLine && !visible`; "Show" shows only those, so a
  stop the user hid stays hidden. Storing `offLine` keeps the note after a reload.
- Not handled: a branch stop of route A that route B's drawn line passes through stays hidden
  when B is added (the merge happens in the data layer's `mergePosterStops`).

## Lane parity (answer 15)

- `PosterBraidLayer` reports its lines with what braid made them for (routes, zoom, pixel widths);
  the editor keeps the latest (`screenLanes`) and the export takes them as `ExportOptions.lanes`.
- The export draws them as they are (`PosterLinesLayer` with the lanes' spacing) when they fit:
  same routes by value and the same `width × 2^-zoom` (the scale plan.ts keeps at every size).
  Otherwise it calls braid itself and warns that the order may differ. Why reuse the lines and
  not only the order: braid takes no lane order, and its session memory is what keeps the order.
- A report is skipped while a newer braid call is under way, so a snapshot never pairs old lines
  with new inputs.

## Print shop (answer 13)

- Bleed 3 mm, slug 10 mm (page = trim + 20 mm each way), crop marks 0.25 pt black from 4 to 9 mm
  off the trim, on the trim lines: clear of the bleed. Still RGB.
- The paper color fills trim + bleed; the map runs into the bleed only on sides where its box meets
  the trim (full-bleed: all four); its view and labels stay those of the trim box, so the poster
  is the same as without bleed.
- Frame text, badges and legends keep 3 mm inside the trim; only full-bleed's credit strip was
  closer: its text moves in and the strip grows inward by as much and out into the bleed.
- PDF: MediaBox = page, TrimBox = the paper, BleedBox = paper + 3 mm. PNG: a `Comment` text
  chunk says where the trim is. File names end in `-bleed`.
- The Mapbox logo stays inside the trim map box (plus the safe margin).

## Dev pages (answer 19)

- `devPagesEnabled()`: `TRANSIT_LIFE_DEV_PAGES=1` on, `=0` off, else on unless
  `NODE_ENV=production`. It replaces `TRANSIT_LIFE_HIDE_DEV_PAGES`. The Playwright web server and
  CI set the flag. Locally, a server reused on port 3100 must be started with it.

## Phones (answer 16)

- Below 640 px the editor opens view-only: top bar (name, save status, Save file, Export), a note,
  and the poster without editing or "Fit". "Edit anyway" (until the page reloads) brings back the
  stacked editor. The home page and the export dialog are unchanged.
- The editor's Vitest browser test sets a 1280 × 800 page: Vitest's default page is 414 px wide.

## Later requests

- Twenty more built-in stickers in the set's style, with no mirrored copies (flips are a
  transform now). A test checks each listed sticker has a small SVG with no script, links or
  outside images.
- Routes step: the data layer's optional `endpoints` replaces the long name and `city` follows
  the mode; the filter matches the city. Both are read defensively (`src/editor/route-text.ts`).
  Hebrew pieces get `dir="auto"` and their own ellipsis, so the cut is at the end of their
  reading direction.

## Bug: the export ignored the map's zoom

- Root cause: deck.gl flags a wheel or key zoom as `isZooming`/`isPanning` and clears the flags
  only when its smooth transition ends. The map's view state is controlled and rebuilt without
  transition props, so no transition ran and the flags never cleared. `PosterMap` held the view
  report while any flag was set, so after one wheel zoom no view change reached the document:
  the screen showed the zoom, the export (and autosave) used the old view.
- Fix: only a held pointer (`isDragging`: a drag or a pinch) holds the report back; the 250 ms
  settle timer already waits for a zoom to stop. Export, preview zoom and auto-fit were checked
  and were not involved (the export's zoom-at-width matches the screen's).
- `e2e/editor-export-view.spec.ts` zooms and drags the map at a 200 % preview, exports an A4
  PNG and compares where two lines sit in the file and in a screenshot (within 2 %).

## Export preview

- After an export the dialog shows a 360 px thumbnail (painted from the same bands while the
  file is made, as a data: image) and a "Preview" link opening the PNG or PDF in a new tab from
  its blob: URL. Top-level navigation is not limited by our CSP; `img-src` allows data:.
- Closing the dialog revokes the URL (before, only unmounting did). Headless Chromium has no
  PDF viewer, so the PDF preview is tested as "the link is the same blob Download saves".

## For the merge

- Nothing in `src/data` must change for `visible` (optional). `src/poster/dev/samples.ts`,
  `showcases.ts` and `PosterPreview.tsx` still name the London sample the data branch removes.
