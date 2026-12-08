# Phase 2 · B map and render: notes

Agent B owns `src/map/`, `src/poster/` and `e2e/map.spec.ts`; it also added `src/app/dev/poster/`
(the preview page the task asked for). The full report is in the scratchpad
`reports/phase2-map.md`.

## Decisions

One line each, with why.

- **deck.gl owns the camera for every background; the street map follows passively** (MapLibre or
  Mapbox with `interactive: false`, moved with `jumpTo` from deck's view state). Why: one gesture
  and drag model for plain, OpenFreeMap and Mapbox; deck 9.4's interleaved mode breaks with
  MapLibre 6; two canvases are what the tiled export composites anyway (export research §1). So
  deck is drawn _over_ the map, not interleaved into its GL context.
- **MapLibre's worker** is pointed at `new URL('maplibre-gl/dist/maplibre-gl-worker.mjs',
  import.meta.url)` with `setWorkerUrl`. Why: MapLibre 6 names its worker at run time, so bundlers
  do not copy it. Verified: Turbopack emits it in dev and in `next build`, and street maps render
  from `next start`.
- **The plain background is the map box's CSS color; deck draws transparent over it.** Why: no
  tiles, no token, nothing to load; the export paints the color itself.
- **Four curated OpenFreeMap backgrounds**: positron "Light gray streets" (natural), liberty "Muted
  streets", bright "Faded print" (gray, washed toward the paper), dark "Dark streets". Fiord still
  draws for documents that use it but is not offered. Why: the schema has no tone field, so each
  style has a fixed tone (`OPENFREEMAP_INFO`); see Questions.
- **Poster treatment of street styles** (`basemap-style.ts`, via MapLibre `transformStyle`): drop
  POI icons and names, road names, shields, house numbers, one-way arrows, 3D buildings; keep
  place and water names at reduced opacity. Why: the routes and stop labels are the poster.
- **Street maps get a casing under the route lines** in the map's background color. Why: lines
  read over busy streets; on the plain background it is not needed.
- **One `PosterBraidLayer` (subclass of `BraidLayer`, id `routes`) per poster.** It reads
  `state.result` to snap stop markers onto the shifted lanes, drops braid's fixed dark station
  bars, draws labels and leaders, and overrides `isLoaded` to wait for braid (and to settle when
  braid failed). Braid gets no `stations`: we snap our own, so zoom changes stay cheap.
- **Braid input**: one LineString per route (its longest part), id = the route's key, cached by
  geometry identity (`braidRoutesFor`), so a color change does not recompute braid. Inputs braid
  would refuse (70 routes, 200 km box, 2,000 km, antimeridian) or a braid error fall back to plain
  unbundled lines; `MapStatus.braidProblem` says why.
- **Per-route line width is not possible**: braid has one `lineWidth` and lanes assume equal widths,
  and the schema has none. All routes use `style.lineWidth`; colors are per route.
- **Interchange markers**: a capsule from the first to the last lane of a stop, but only across
  lanes that sit side by side (within 1.6 line pitches); a stop served on two separate streets gets
  two markers. Why: long diagonal capsules across unrelated streets looked broken.
- **Label offset `[0, 0]` means "place automatically".** Any other offset is the user's, in poster
  units, with the document's anchor. `onLabelMove(stopId, offset, anchor)` sends the anchor too
  (an extra parameter), because an automatic label may have used another anchor than the document
  says; it never sends `[0, 0]`.
- **Automatic labels avoid collisions**: candidate spots (right side, left side, above, below),
  first one inside the map, clear of other labels and markers and off route lines; else one that
  only crosses a line; else hidden (counted in `MapStatus.labelsHidden`). User-placed labels and
  the selected stop's label always show. Placement uses the **document's** view at the map's size,
  not the current pan, so the screen and every export tile agree.
- **Leader lines** appear when a label is more than about three text heights from its dot.
- **Labels under 4.5 CSS px are not drawn on screen** (thumbnails); `minLabelPx: 0` for export.
- **Fonts**: frame text is measured and labels are rasterized only after `document.fonts.load` of
  the poster's two fonts (4 s timeout). Why: deck.gl caches its glyph atlas per font, and line
  breaks come from canvas measurements.
- **Gestures report once**: the view after the gesture settles (250 ms), label and stop drags at
  pointer-up (with a live local preview meanwhile), stickers at gesture end or per key press.
  Why: one undo step per gesture, no store churn per frame.
- **Double-click zoom is off.** Why: deck.gl otherwise holds back every click to wait for a second
  one, and selection lagged by ~300 ms.
- **Layouts are data** (`src/poster/layout-spec.ts`, `layouts.ts`): boxes anchored to the paper's
  edges in poster units, fonts in poster units, colors by palette role; `computeFrame()` resolves
  them, `fitFrame(frame, measure)` fits text and legends, and the DOM renders every fitted line
  explicitly, so a canvas painter breaks lines the same way.
- **Four layouts**: classic (title band on top, as the task describes; the schema comment says
  "title block below"), full-bleed (map fills the paper, card in a corner), swiss (big line badge,
  heavy rules), framed (museum print with a double rule and centered caption).
- **Stickers are DOM**: built-in SVGs by `<img>` (same origin, never inlined), uploads only as
  `blob:` or raster `data:` URLs passed in `stickerImages`; each interactive sticker is a
  `<button>` with keyboard moves (arrows, +/-, [ ]).
- **`/dev/poster` is in every build**, `noindex`, sample data only; `TRANSIT_LIFE_HIDE_DEV_PAGES=1`
  turns it off at run time. Why: e2e runs against `next start`, and `playwright.config.ts` (P1)
  sets no environment for a build-time flag.
- **Preview fixtures** are the four sample networks converted to poster documents
  (`src/poster/dev/fixtures/`, parsed with `parsePoster`), two longest parts per route, same-name
  stops within 400 m merged. Why: map/poster may not import `src/data`, and agent A's samples are
  not on this branch.
- **No dependency changes, no CSP change.** The CSP already has `'wasm-unsafe-eval'` and
  `worker-src 'self' blob:`; MapLibre's worker is same-origin.

## Questions (with the assumption taken meanwhile)

- **Add `swiss` to `LAYOUT_IDS`?** It is an enum value added, old files stay valid. _Assumption:_
  PosterView takes `layoutOverride` for layouts the schema lacks; the preview uses it.
- **Add an optional `tone` (`natural | muted | faded`) to the `openfreemap` basemap?** It would let
  any style be muted or faded. _Assumption:_ each style has a fixed tone (`OPENFREEMAP_INFO`).
- **Agent A: default label offset `[0, 0]`.** `toPosterStops` emits `[12, 0]`, which this renderer
  reads as a user offset (12 units right, no collision handling). _Assumption:_ phase 3 switches
  the default to `[0, 0]` (automatic).
- **Per-route line widths?** braid cannot draw them. _Assumption:_ one width for all routes.
- **Stops off the drawn line** (a branch that is not the route's longest part, e.g. London's
  District to Richmond) are drawn where they are, unconnected. Should the data layer drop them or
  should the editor warn? _Assumption:_ draw them; the user can remove them.
- **Is `/dev/poster` acceptable in production?** _Assumption:_ yes (sample data, noindex, opt-out
  flag); phase 4 can flip it to opt-in by setting the flag in the e2e web server.
- **Mapbox is untested** (the token is revoked). Its logo is a DOM control, not in a canvas, so the
  phase-3 export must paint the logo itself next to the printed "© Mapbox © OpenStreetMap".
