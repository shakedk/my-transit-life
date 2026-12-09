# Fix M (map and poster): decisions, calls for other owners, questions

Branch `worktree-agent-a32b30ab1bb5445c0`, based on `v2` at `01faf12`. Owns `src/map/` and
`src/poster/` only.

## Decisions

- **Fit uses labels, not a padding guess.** `fitPosterView` keeps every visible label inside the
  map box, each in the place that sticks out least (the two spots automatic placement tries
  first, off the stop's own line). The margin is 3.5 % of the box's shorter side. Label widths are
  estimated per character (no font measuring), so the fit is deterministic before and after the
  fonts load and `isFittedView` stays stable.
- **The map region was already the right aspect.** The old fit used the layout's real map box;
  the empty band on portrait paper is the network's own aspect (Berlin U-Bahn is about 1.6:1).
  The fit now reaches the box's edges on the binding axis; the rest is what
  `suggestOrientation()` is for.
- **`suggestOrientation` compares printed size**, not zoom (portrait and landscape have different
  millimetres per poster unit), and weighs the layout: classic landscape keeps a short map strip,
  so the Berlin U-Bahn prints about as large and nothing is suggested. Threshold 1.25×.
- **One stop** shows 1.2 km across the map's shorter side (zoom about 14.6 on A3 in Berlin).
  **Antimeridian:** longitudes are unwrapped at the widest empty arc before fitting; the plain-line
  fallback moves coordinates by whole turns to the view's side of the globe.
- **Label obstacles:** stickers (turned rectangles, exact separating-axis test) and every filled
  box or text the layout paints over the map. Rules around the map are not obstacles.
- **Lines as obstacles:** a label keeps clear of half the drawn line width (casing included), not
  just the centerline. Corner spots (four diagonals) are tried before accepting a spot that touches
  a line. A label that only fits on a line is still drawn there (hiding it on a one-line poster is
  worse), but that is now the last resort.
- **Too-small labels:** below 4.5 CSS px the editor still draws labels (down to 2 px, so they can
  be seen and grabbed) and `MapStatus.labelsTooSmall` is true. Thumbnails still leave them out;
  the export prints them at full size.
- **Stops off the map** are not placed and not counted in `labelsHidden`.
- **Braid fallback** (`PosterLinesLayer`) draws stops, labels, picking and drags like the braided
  map. Only an error from the `routes` layer itself means braid failed.
- **Mapbox:** one `GET styles/v1/mapbox/light-v11` per token and page load. 401/403 = rejected
  for the session; network errors and 5xx are asked again on the next check; `sk.` tokens are
  rejected without a request. Mapbox styles are offered only for an accepted token. A Mapbox
  poster with a rejected or missing token draws its fallback color, no Mapbox credit, and
  `basemapError` carries the reason.
- **Colors:** the map and the legend both draw `route.color` from the document; nothing in
  `src/map` or `src/poster` changes it. The mismatch is the routes list (see below).
- **Swiss badge:** long names shorten to initials (`H&C`) or three letters (`BAK`) instead of
  being cut at six; a poster of several lines uses the accent color, not the first line's.
- **Smaller fixes:** interchange capsules run square to the line; leaders follow zoom gestures; a
  drag re-snaps only the dragged stop; a cancelled touch drag is forgotten at the next drag start;
  a dropped stop is stored on its line (where its dot is drawn); a passing tile error clears on the
  next idle; a paper-color change rebuilds the street map only for the faded tone.

## Calls other owners need to make

### Editor (`src/editor/`)

1. **Style picker, Mapbox:** replace `basemapChoices(mapboxToken())` with

   ```ts
   import { basemapChoices, mapboxToken } from '@/map/basemaps';
   import { mapboxNote, useMapboxStatus } from '@/map/mapbox-token';
   const token = mapboxToken();
   const mapbox = useMapboxStatus(token); // one style request, cached
   const choices = basemapChoices(token, mapbox); // Mapbox styles only when accepted
   const note = mapboxNote(mapbox); // show under the picker when not null
   ```

2. **Status caption** (`PosterCanvas.tsx` `statusNote`): after the basemap and braid checks, add
   `if (status.labelsTooSmall) return 'Labels are too small to read at this preview size; they print at full size.'`
   and include `labelsTooSmall` in `useMapStatus`'s equality check.
3. **Suggest landscape:** `import { suggestOrientation } from '@/poster/PosterView'`;
   `const advice = suggestOrientation(poster)` returns `{ orientation, gain }` or null. Show e.g.
   "This network is wide: landscape prints it 1.4× larger" with a button that sets
   `layout.orientation` (autoFit refits).
4. **Routes list colors (M6):** the badge for a route not on the poster uses
   `routeBadgeColors(route, listIndex)` (`RoutesStep.tsx:265`), but the route is drawn with
   `pickRouteColor(route, takenColors)`. Use the poster route's color when it is on the poster,
   else `pickRouteColor(route, poster.routes.map((r) => r.color))`, so badge, legend and map agree.
5. Export dialog: pass `usableMapboxToken(token, mapboxStatusNow(token))` (from
   `@/map/mapbox-token`) instead of the raw token, after the status hook has answered.

### Export (`src/export/`)

1. **Label obstacles** (needed for the export to place labels exactly as the screen):
   in `map-renderer.ts` `buildLayers`, add
   `labelObstacles: labelObstacles(frame, poster.stickers, plan.cssWidth / 1000)` to the
   `createPosterLayers` input (`import { labelObstacles } from '@/poster/label-obstacles'`; the
   frame is the one `export-poster.ts` already computes: pass it into `MapRendererInput`).
   Without it the export places labels under stickers.
2. **Mapbox:** before `createExportBasemap` for a `mapbox` basemap,
   `const status = await checkMapboxToken(token)`; if `status.state !== 'valid'`, use no token
   and print no Mapbox credit (as PosterView does).
3. `onError`: use `isBraidError(layer)` from `@/map/layers` instead of
   `layer?.id.startsWith(ROUTES_LAYER_ID)` (that also matched sublayers).

### Data (`src/data/`)

- `pickRouteColor` could skip palette colors within ΔE ≈ 15 of a color already on the poster
  (M1 auto-red `#E4002B` next to U2's `#DA421E`).
- `to-poster.ts` averages merged platforms' longitudes: across the antimeridian that lands near 0°.
  Average unwrapped longitudes.

## Questions for the owner (assumption taken)

- Should a label that only fits on a line be hidden instead? Assumed drawn (single-line posters
  would lose stations).
- Dense whole-network posters (London) still look busy: the document's dot size is large for its
  line width. A "smaller dots on dense networks" default is a data/editor choice; not changed.
