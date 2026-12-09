# v2 decisions

One line each, newest last: the decision, then why.

- Rewrite at the repo root on `v2`; delete the old v1 app files there (they stay on `main` and in history). Why: owner asked for a from-scratch rewrite at the root.
- Do not carry over the commercial fonts or agency logos from v1. Why: public repo; they are not ours to publish.
- Routes are filtered on our side after paging through all of an operator's routes. Why: Transitland ignores `route_short_name` and `search` for this (verified 2026-12-08).
- Add a keyless street basemap (MapLibre GL + OpenFreeMap) as the default and keep Mapbox optional. Why: the old Mapbox token is revoked (401), and the app must look good with no keys.

## Phase 1 · foundation

- pnpm 12's `allowBuilds` is the build-script allow-list (it replaced `onlyBuiltDependencies`); only `lefthook: false` is listed, nothing else needs a build. Why: pnpm 12 has no `onlyBuiltDependencies`; `pnpm prepare` installs the hooks.
- Also `trustPolicy: no-downgrade` and `saveExact: true` in `pnpm-workspace.yaml`. Why: transit-braid's supply-chain rules; exact pins by default.
- Versions are the newest at least 5 days old on 2026-12-08: Next 16.5.0 (not 16.5.1), oxlint 1.96.0, oxfmt 0.81.0, lefthook 2.2.4, maplibre-gl 6.20.0, mapbox-gl 3.36.1. Why: the 5-day rule.
- TypeScript 7.0.2, as transit-braid. Why: Next 16.5 runs it for its build type check without problems (verified).
- Fonts come from `@fontsource` packages (OFL), loaded by `src/fonts/load-fonts.ts`, not `next/font/google`. Why: builds and tests work offline, and the CSP needs no font CDN.
- CSP lives in `next.config.ts` headers (built in `src/security/headers.ts`) with `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`, no nonce. Why: a nonce needs a proxy and makes every page dynamic; revisit in phase 4. `'wasm-unsafe-eval'` is required by transit-braid.
- Route and stop ids in the poster are provider-chosen keys (live: Transitland numeric id; sample: Onestop id); networks keep Onestop ids. Ids allow non-ASCII letters. Why: route Onestop ids are not unique (BVG `r-u33d-m8`), and stop ids contain letters like `ö`.
- Poster units: the poster is 1,000 units wide at every paper size; `view.zoom` is the zoom at 1,000 CSS px. Why: one document draws the same at A4 and A0, and braid's lanes stay the same.
- New posters get the OpenFreeMap `positron` background; tests pass `PLAIN_BASEMAP`. Why: the brief makes OpenFreeMap the default street background and plain the test background.
- MapLibre GL 6 drawn under deck.gl, not interleaved (B built it without `MapboxOverlay`, see Phase 2 · B map). Why: deck.gl 9.4's interleaved mode breaks with MapLibre 6 (transit-braid AGENTS.md).
- `@cantoo/pdf-lib` 2.11.1 is installed now for phase 3. Why: the export research recommends the maintained fork; installing once avoids lockfile conflicts later.
- Poster caps: 30 routes, 1,000 stops, 100 stickers, 1,000,000 points, 32 lines per route, 20,000 points per line; uploads PNG/JPEG/WebP up to 5 MB and 4,096 px. Why: bound memory and render time for imported files; transit-braid refuses more than 70 lines or 1 M points.
- `.gitleaksignore` lists the two v1 history findings (the old, revoked Mapbox token in `components/map.tsx`, 2023 and 2024). Why: main's history is public and never rewritten, and CI scans the full history.
- `BRIEF.md`, `DECISIONS.md` and `QUESTIONS.md` are excluded from oxfmt. Why: several agents edit them live; a format check on them would fail `pnpm check` mid-run.
- e2e runs against `next start` on port 3100 after `pnpm build`; `e2e/fixtures.ts` aborts requests to any other host. Why: tests must never need the network.
- CI runs `pnpm check:app` plus separate jobs for gitleaks (full history), zizmor (online) and `pnpm audit` (all deps); actions are pinned to SHAs verified against their tags. Why: transit-braid's CI layout.
- mapbox-gl is proprietary (Mapbox Terms), kept because the brief requires it; load it only when a token is set. Why: optional basemap.
- `pnpm audit` on 2026-12-08: no known vulnerabilities.

## Phase 2 · A data

- API: six GET routes with query params only (`/api/status`, `/api/networks?search=`, `/api/network?id=`, `/api/routes?network=`, `/api/route-geometry?route=`, `/api/stops?route=`), each taking exactly its parameters (`z.strictObject`, repeated params refused). Why: the architecture's suggested API, plus a status probe and one network with its license credit.
- Input is checked before the key: bad input is a 400 even on a server without a key. Why: deterministic answers, and e2e tests that never reach Transitland.
- No key → 503 `unavailable`; Transitland 401/403 → also `unavailable` (logged with "check TRANSITLAND_API_KEY"). Why: the client falls back to the samples on `unavailable`.
- Live route keys are Transitland's numeric ids (`^[0-9]{1,15}$`); sample route keys are Onestop ids. Why: the contract; `r-u33d-m8` is a bus and a tram.
- Sample network ids end in `~sample` (`o-u33d-berlinerverkehrsbetriebe~sample`), and the client routes calls by that suffix (networks) and by numeric vs Onestop keys (routes). Why: the same operator can be listed live and as a sample.
- A route's geometry and stops come from one upstream call, `/routes/{id}?include_geometry=true`, using its `route_stops`. Why: exact for that route record (no Onestop-id collisions, no second feed) and one call instead of two. Cost: live stops have `onestopId: null` and `station: null`.
- Feed choice when an operator publishes through several feeds: rank feeds by route records, then colored routes, then lowest feed id; keep the best feed's record of each line; another feed's record lends its color when the kept one has none. Why: one network's stop ids come from one feed (live BVG 2026-12-09: DELFI and VBB tie at 261 records, VBB wins on colors, so U-Bahn lines have their real colors).
- Lines are deduped by mode + short name + long name (case-insensitive); the most common Onestop id, then the lowest numeric id, is kept. Why: London lists each line once per timetable plus short variants (27 records → 11 lines, verified live).
- Geometry: invalid points and repeats dropped, identical lines (either direction) dropped, longest line first, capped at 32 lines / 20,000 points; `toPosterRoute` keeps only the longest line. Why: braid takes one LineString per route (braid report §5); the poster stays small; stops are sorted along that same line.
- Stops are sorted by projecting onto the longest line (local flat projection). Why: feeds list them in id order.
- Search results carry a generic credit; `/api/network` reads the GTFS feeds' license records (cached a day) and builds the real one (feed attribution text, else "Data: <name or license host>, <SPDX>", plus "Via Transitland (transit.land)."). Why: reading licenses for every search result would cost many upstream calls; the poster's network must come from `getNetwork`/`useNetwork`.
- Samples are normalised at build time by `src/server/samples/convert.ts` (the live proxy's functions) into `public/samples/` (`index.json` + four files) and served as static files; `generate.test.ts` regenerates them only with `SAMPLES_SOURCE`, `samples.test.ts` checks them on every run. Why: no normalisation code in the browser; `data` may not import `server`.
- Server caches: per-kind LRU with TTL (search 1 h, network and feed licenses 24 h, route lists 12 h, routes 24 h, "not found" 10 min); identical in-flight questions share one upstream call. Responses `public, max-age ≤ 3600, s-maxage` (search 1 h, routes 6 h, route data 24 h); errors `no-store`. Why: the free tier has a monthly cap.
- Rate limits (in memory, per process): 60-request bursts then 1/s per client address (`X-Forwarded-For` first hop, else `X-Real-IP`), and the same budget for all upstream calls together. Why: stop a runaway client; protect the monthly quota.
- Upstream fetch: 15 s timeout, 20 MB answer cap, `redirect: 'error'` (a redirect would carry the apikey header elsewhere), allow-listed endpoints and params only; logs name the endpoint, never the URL, params or key.
- `import 'server-only'` in `src/server/transitland-key.ts` and `src/server/context.ts` without adding the `server-only` package; tests stub it with `vi.mock`. Why: Next resolves it itself (verified with `next build`), so no new dependency.
- Client: the live provider keeps finished answers in small bounded maps (on top of the HTTP cache); requests in flight are not shared, so each caller can cancel its own.
- One station rule for the whole app: `toPosterStops` merges a station's platforms and `mergePosterStops` merges interchanges across routes when stops have the same base name (without "(Berlin)", "Bhf", "… Station") within 250 m; platforms sit at their midpoint, keyed by the first one's id. Labels drop a qualifier at least 60 % of a route's stops repeat; street names are never cut. Why: one station with every route id is what braid and "interchanges only" need (the editor's own name-only matcher was replaced by this at integration).
- Route colors: the feed's color, else the first of 12 palette colors (`ROUTE_PALETTE`, each ≥ 4.5:1 against white or the default ink) not yet on the poster (`pickRouteColor`); badges use `routeBadgeColors`. Why: most feeds send no color (BVG buses and trams, all of London).
- No dependency added.

## Phase 2 · B map

- deck.gl owns the camera and every gesture for every background; MapLibre or Mapbox is a passive map under deck's canvas, moved with `jumpTo`. Why: one gesture and drag model for all backgrounds; two canvases are what the tiled export composites.
- MapLibre's worker is set with `setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url))`. Why: MapLibre 6 names its worker at run time, so bundlers do not copy it (verified in dev and `next build`).
- The plain background is the map box's CSS color; deck draws transparent over it. Why: nothing to load; the export paints the color itself.
- Four curated OpenFreeMap backgrounds (positron light, liberty muted, bright faded, dark); fiord draws for old documents but is not offered. Why: a small set that reads as posters.
- Street styles drop POI icons and names, road names, shields, house numbers, one-way arrows and 3D buildings (`basemap-style.ts`, MapLibre `transformStyle`). Why: the routes and stop labels are the poster.
- Street maps get a casing under the route lines in the map's background color. Why: lines read over busy streets.
- One `PosterBraidLayer` (a `BraidLayer` subclass, id `routes`) reads `state.result` to snap markers to the shifted lanes, drops braid's station bars, draws labels and leaders, and makes `isLoaded` wait for braid. Why: braid has no result callback; exports must wait for finished lines.
- Braid gets one LineString per route (its longest part), keyed by route id and cached by geometry identity; inputs braid would refuse (70 routes, 200 km box, 2,000 km) or a braid error fall back to plain lines (`MapStatus.braidProblem`). Why: braid report §5.
- One line width for all routes (no per-route width). Why: braid has one `lineWidth`.
- Interchange markers are capsules only across lanes that sit side by side (within 1.6 line pitches); a stop on two separate streets gets two markers. Why: long diagonal capsules looked broken.
- Label offset `[0, 0]` means "place automatically"; any other offset is the user's (poster units, with the document's anchor); `onLabelMove` sends the anchor too and never `[0, 0]`. Why: an automatic label may use another anchor than the document says.
- Automatic labels try right, left, above, below; first inside the map, clear of labels and markers and off the lines, else only crossing a line, else hidden (`MapStatus.labelsHidden`); placement uses the document's view at the map's size. Why: the screen and every export tile agree.
- Leader lines appear when a label is more than about three text heights from its dot; labels under 4.5 CSS px are not drawn on screen (`minLabelPx: 0` for export).
- Fonts load (`document.fonts.load`, 4 s timeout) before frame text is measured and before the label layer is created. Why: deck caches glyph atlases per font; line breaks come from canvas measurements.
- Gestures report once: the view 250 ms after it settles, label and stop drags at pointer-up, stickers at gesture end or per key press. Why: one undo step per gesture.
- Double-click zoom is off. Why: deck otherwise holds every click back about 300 ms.
- Layouts are data (`layout-spec.ts`, `layouts.ts`): boxes in poster units anchored to the paper's edges, fonts and colors by role; `computeFrame()` resolves them and `fitFrame(frame, measure)` fits text, so a canvas painter breaks lines the same way.
- Four layouts: classic (title band on top), full-bleed (card over the map), swiss (line badge, heavy rules), framed (double rule, centered caption).
- Stickers are DOM: built-in SVGs by `<img>` (same origin, never inlined), uploads only as `blob:` or raster `data:` URLs; each interactive sticker is a `<button>` with keyboard moves.
- `/dev/poster` ships in every build (`noindex`, sample data only, `TRANSIT_LIFE_HIDE_DEV_PAGES=1` turns it off). Why: the map e2e runs against `next start`.
- Preview fixtures (`src/poster/dev/fixtures/`) are the four samples as poster documents, parsed with `parsePoster`. Why: `map`/`poster` may not import `src/data`.
- No dependency or CSP change for the map: the CSP already had `'wasm-unsafe-eval'` and `worker-src 'self' blob:`.

## Phase 2 · C editor

- A hidden stop is `dot.shape: 'none'` with its label off; showing it resets `dot` to `null`. Why: `PosterStop` has no visibility flag, and keeping hidden stops in the document lets them come back without the network (offline, imported posters).
- A route's stop order is computed, not stored: the poster's stops are projected onto the route's longest line. Why: after merging interchanges, the document order no longer follows each route.
- Flip without a schema field: a built-in sticker swaps to its mirrored file (`<id>-flipped.svg`, shipped beside each sticker); an upload is redrawn mirrored into a new asset. Why: `Sticker` has no flip field and `src/domain` is P1's; if `flipX` is added later, only `src/editor/stickers/flip.ts` changes.
- Uploads are checked from the header before decoding (PNG IHDR, JPEG SOF, WebP VP8/VP8L/VP8X): magic bytes, 5 MB, 4,096 px a side; then decoded, scaled to at most 2,048 px and re-encoded as PNG (WebP 0.9 when a PNG would pass 5 MB). Why: a small file can claim gigapixels; we store only pixels we encoded.
- Importing never overwrites: an imported file becomes a new poster with a new id; its images are cleaned like fresh uploads under new asset ids; stickers with a missing or bad image are dropped with a warning; files over 50 MB are refused before reading. Why: a file can't replace saved work or another poster's images.
- IndexedDB: three idb-keyval databases (`transit-life-posters`, `-assets`, `-prefs`); a poster record is the document; reads go through `parsePoster()`, and `savePoster()` checks first so a broken document never replaces a good copy. Why: idb-keyval has one store per database; the schema already versions the document.
- Autosave 700 ms after the last change and right away on `pagehide` / `visibilitychange`, one save at a time; a new poster is saved only after its first edit. Why: no empty posters in "My posters" from just visiting the editor.
- Which poster `/editor` opens: `?id=…` a saved one, `?new=1` a new one, plain `/editor` the poster this tab was editing (sessionStorage), else a new one; the address bar is then tidied to `/editor`. Why: a reload keeps the work, a new tab starts fresh, and the smoke test expects `/editor`.
- Unused uploaded images are deleted when the home page loads, after a 24-hour grace period. Why: undo and unsaved editors may still need a just-removed image.
- Undo history: 100 steps; edits with the same coalesce key within 1 s merge (typing, sliders, color pickers, nudges, map pans, drags); a slider release ends the run; selection and save status live in the store but never in the history.
- A map reporting its current view changes nothing (`setView` returns the same poster). Why: maps report their view on mount; that must not make an undo step or "unsaved changes".
- Keyboard: ⌘/Ctrl+Z, ⌘/Ctrl+Shift+Z or Ctrl+Y, Delete/Backspace, arrows (Shift ×10), Escape; nothing fires in text fields, and arrows leave radios, sliders and listboxes alone. Delete removes a sticker or route and hides a stop or label (all undoable).
- Selecting a stop in the list selects its label; the properties panel has an "Arrow keys move: the label / the stop" switch. Why: labels are what people adjust; moving a station off its line should be deliberate.
- Picking a network names an untitled poster after it and fills empty text: the city from `place` as the title ("Berlin, Germany" → "Berlin"), the network as the subtitle.
- Route color presets: six poster palettes (each with a matching plain map color), four route color sets ("Vivid" is the data layer's `ROUTE_PALETTE`), and "Network colors" when the network's route list is loaded.
- Home thumbnails are a small SVG of the routes, not `PosterView`. Why: one WebGL context per card would hit the browser's context limit.
- Export opens the print export dialog (`src/export/ExportDialog`, through `src/editor/PrintExport.tsx`); the phase-2 placeholder is gone. Why: phase 3 landed.
- Styling: CSS Modules with tokens on a `.theme` class (`src/editor/ui/theme.module.css`), because `globals.css` is P1's; text keeps at least 4.5:1 contrast; card radios cover their card (opacity 0), so the input is the real click target and focus shows on the card.
- No new dependencies.

## Phase 2 · integration (data + editor)

- The editor calls `src/data` directly (`useNetworks`, `useRoutes`, `getNetwork`, `loadPosterRoute`, `pickRouteColor`, `routeBadgeColors`, `toPosterNetwork`, `mergePosterStops`, `removeRouteStops`, `longestLine`); `src/editor/data/network-data.tsx` now only supplies the provider through React context, and C's own query hook, debounce, stop matcher, color picker and contrast helper are gone. Why: one implementation of each rule; tests still inject a provider.
- A picked network is loaded with `getNetwork` before it goes on the poster (spinner on its row; on failure a toast and nothing changes). Why: search results carry a generic credit, and this keeps the pick one undo step with the right credit.
- `useNetworks`' `notice` shows under the network search (for example "live data is off, only the sample networks are listed").
- The data hooks take `{ retry }` (bump it to load again). Why: the editor's "Try again" buttons, without a second query hook.
- A route load is aborted when the poster switches network, not when the routes step unmounts; its color is picked again when it goes in. Why: moving on to the stops step should still add it, and two routes ticked together must not get the same palette color.
- At the 1,000-stop cap the editor refuses a route instead of adding it with stops missing. Why: `mergePosterStops` silently stops adding at the cap.
- Colors are compared case-insensitively in the editor. Why: feeds and `ROUTE_PALETTE` use upper case, the color inputs lower case.
- Editor tests run on the real `createAppProvider` over a fixture sample file and a fake `/api`; fixture and imported-test-poster sample ids end in `~sample`. Why: real code, no mocks of our modules (ARCHITECTURE §7); a sample id without the suffix is sent to the live API.
- Vitest browser project: `optimizeDeps.include` lists the browser tests' dependencies, and browser test files run one at a time. Why: after the editor merge, a stale-but-valid Vite cache lacked idb-keyval/zustand, Vite re-bundled mid-run and reloaded, and the Editor browser tests failed; parallel files also share one origin's IndexedDB, which several of them clear. `Editor.browser.test.tsx` keeps its `process.env` shim.
- The editor's main e2e flow always runs on the bundled BVG sample (no self-skip).

## Phase 2 · integration 2 (map + editor)

- `swiss` joins `LAYOUT_IDS` with no schema version bump; `RENDER_LAYOUT_IDS` is now the schema's list (names kept for callers). Why: an added enum value leaves old files valid.
- Tiled basemaps take optional `labels` (`none` / `minimal` / `all`; missing = `minimal`), and OpenFreeMap an optional `tone` (`natural` / `muted` / `faded`; missing = the style's default). No version bump. Why: optional fields with defaults read old files as before.
- `minimal` keeps only district (suburb) and water names, in 9 px spaced capitals at about half opacity; map names always sit under the routes because deck draws on its own canvas above the map. Why: town and city names competed with the poster's labels and title.
- The style panel offers the layout Swiss, a map tone and place names (None, Few, All); switching street styles keeps the place-name setting. Why: one control per choice the schema now has.
- `toPosterStops` gives new labels offset `[0, 0]` (automatic). Why: `[12, 0]` counted as hand-placed and skipped collision handling.
- The map follows the routes (`autoFit` in the editor store, not in the document): adding or removing routes or changing layout, paper or orientation refits in the same undo step until the user pans or zooms; "Fit to routes" turns it back on; opening a poster turns it on when its view matches the fit. Why: fitted by default without undoing the user's framing.
- Fitting uses the renderer's `fitPosterView` (exact map box, room for labels); the editor's rough `MAP_SHARE` fit is gone, and `actions.ts` imports the pure `@/poster/fit`. Why: one fit, matching the layout.
- Fit padding is about half a typical label on the right, a little on the left. Why: a third of the map reserved for labels made posters look zoomed out.
- `PosterView` gains an optional `onLabelsPlaced` (where each label was drawn, as a hand-placed offset and anchor); the editor keeps it outside the store (`labelSpots`), and nudges and "By hand" start there. A hand-placed offset is never exactly `[0, 0]`. Why: an automatic label became the user's without jumping.
- The inspector shows a label's placement as Automatic or By hand (alignment and offsets only by hand). Why: offsets mean nothing for an automatic label.
- The map pans by keyboard only while nothing is selected. Why: arrows nudged the selected stop and panned the map at once, and the view drifted from the document.
- Label glyphs are rasterized near their drawn size (SDF atlas about 2× in steps of 32 to 128 px) with smoothing and halo set for that size and the Deck's pixel ratio (`label-text.ts`). Why: an 80 px atlas drawn at 10 device px lost strokes and looked crunchy.
- Crowded stop dots shrink until they clear their neighbors, down to 55 %, keeping their outline weight; interchanges keep their size. New posters' default dot is 11 units (was 14) beside 8-unit lines. Why: dense centers were piles of overlapping circles and the dots hid the line colors.
- Automatic labels go to interchanges, then each route's end stops, then the rest. Why: termini are the names people look for.
- The poster's facts line counts only the stops drawn. Why: hidden stops stay in the document.
- `devIndicators: false` in `next.config.ts`. Why: the Next dev badge sat over the poster in dev screenshots; exports never include DOM outside the poster.
- Tests start on the plain background: `Editor` takes an optional `newPoster` factory (browser tests) and `/editor?new=1&background=plain` starts a plain poster (e2e). Why: tests never fetch tiles.
- Vitest browser `optimizeDeps.include` lists the map's dependencies (deck.gl, MapLibre, Mapbox, transit-braid). Why: after the map merge Vite re-bundled them mid-run and loaded a second React, failing the Editor browser tests.

## Phase 3 · export

- Follow the research plan: tiled offscreen map, frame painted on canvas from the layout spec, bands streamed to a deflate encoder, PNG as IDAT chunks, PDF image at the exact page size. Why: measured to hold up to A0 at 300 dpi in headless Chromium.
- Whole-number pixel ratio: CSS width = width / ratio with ratio = round(width / 1000). Why: luma.gl sizes the buffer as floor(css × ratio), so whole ratios make tiles meet on whole pixels; geometry in meters stays the preview's.
- One Deck, one zoom, one tile size per export; tiles only move the center and labels are placed in the whole map's frame. Why: braid computes lanes once and every tile agrees.
- Tiles form a grid anchored at the poster's top-left (each rendered with 8 px plain / 32 px street overlap and clipped); bands are the grid's rows. Why: no tile is rendered twice and bands are independent.
- Each band is painted with 64 spare rows above and below. Why: canvas anti-aliasing of glyphs cut by a band edge differed between bands.
- "Loaded" = braid answered, every layer loaded, no pending layer update, two frames in a row; street maps wait for MapLibre `idle` per tile (30 s cap). Why: copying earlier gave partial tiles.
- The export's street map lives in `src/export/basemap.ts`, mirroring `src/map/tiled-basemap.ts` with pixel ratio, max canvas size, preserved buffer and the idle wait. Why: avoided a conflict while the map was being polished (keep them in step).
- Mapbox in the export: `devicePixelRatio` is overridden while that map exists; the wordmark comes from Mapbox's own CSS. Why: Mapbox has no pixel-ratio option. Untested (token revoked).
- Circle markers are hard-edged at ratio ≥ 3 (optional `sharpEdges` on the map layers). Why: deck's 1-CSS-px anti-aliasing became a 10-device-px blur at A0.
- One zlib stream for both formats (adaptive PNG filters, fflate in a worker); the PDF uses it as `/FlateDecode` with `/Predictor 15`. Why: no re-encode; the e2e proves identical pixels.
- `fflate` 0.8.3 is a direct dependency. Why: already in the tree; 0.8.4 is too new for the 5-day rule.
- The PDF's title is raster with an invisible Helvetica text layer; the Title metadata keeps the full Unicode title. Why: the poster fonts are variable and the only pdf-lib font kit is unmaintained.
- PNG carries pHYs (DPI) and iTXt Title/Software/Copyright (credits); the PDF carries Title, Subject (credits), Creator, Producer, Keywords, dates and language. Why: files say what and whose they are.
- DPI defaults: A4–A1 300 (A1 200 on low-memory devices), A0 200 (150 low-memory); the dialog offers 150/200/300, the API 36–600. Why: print quality within memory.
- Device limits are measured once (longest canvas side, WebGL limits, low memory); budgets 160 MP per export and 48 MP per band on desktop, 40/8 MP on phones; the DPI is lowered to fit and the dialog says so; tiles halve down to 256 px before failing. Why: never crash a tab on big paper.
- Export paper may differ from the document's (same A-series aspect); orientation stays the document's. Why: one layout for every A size.
- The dialog uses the editor's UI primitives (`@/editor/ui/controls`), the only import from `src/export` into `src/editor`; `exportPoster` imports no editor code. Why: one look, small coupling.
- The dialog loads the export code on demand and offers the file as a Download link. Why: pdf-lib and the worker stay out of the editor bundle, and a late programmatic download may be blocked.
- `/dev/export` is a `noindex` test page like `/dev/poster`, hidden with `TRANSIT_LIFE_HIDE_DEV_PAGES=1`. Why: the e2e drives the exporter directly.
- A hidden tab pauses the export (animation frames); the dialog says to keep the tab open. Why: browsers throttle hidden tabs.

## Fix · E editor (review fixes)

- The editor root is `position: fixed; inset: 0` and every scroll box (step panel body, inspector) is positioned. Why: visually hidden legends and inputs (absolute) stretched the page in the Style step.
- Below 1,180 px the inspector is a drawer column, below 900 px a sheet under the poster; both take their own space (the poster shrinks) and open on a selection or the top bar's Properties button. Below 640 px everything stacks and the editor scrolls inside its frame. Why: the inspector covered the poster on tablets; phones stay out of scope.
- Below 1,100 px the top bar shows Import and Save file as icons (names kept for screen readers) and drops the network name; the network badge never shrinks under its neighbors. Why: the bar overlapped itself at 768 px.
- The canvas toolbar sits under the canvas (not over it) and zooms the preview (Fit, 150–400 %, the canvas scrolls); when labels would be under 4.5 CSS px it says so and offers "Zoom in". Why: small previews hid every label silently; the map's floor stays the map's.
- Export is mounted only while open (`PrintExport`), waits for the upload sticker images, and passes no `layoutOverride`. Why: no export code or image reads until someone exports.
- No shortcut fires inside a `<dialog>`; ⌘Z/Ctrl+Z undoes from a focused slider (Delete and letters still leave sliders alone). Why: keys in the export dialog edited the poster behind it; sliders have no undo of their own.
- `setNetwork(poster, network, previous)`: title, subtitle and name follow the new network while empty or equal (case-insensitive) to what the previous network gave; NetworkStep finds the previous summary in recent networks or with `getNetwork`. Why: switching networks kept "BERLIN" on a London poster; user text must never be clobbered.
- A picked network frames its city: the stops of its first metro (else tram, rail, bus) line, zoom capped at 11, applied with `store.amend` (part of the pick's undo step) only if nothing else moved the map. Why: New York posters showed Berlin until the first route; no geocoder or bbox in the data contract.
- Two tabs: autosave writes only over the stored copy it is based on (`savedAt`; read-compare-write in one IndexedDB transaction), and saves are announced on `BroadcastChannel('transit-life-posters')`; a tab that is behind shows a notice (Open the newer version / Keep this version) and never overwrites silently. Why: the second tab silently erased the first tab's edits.
- A storage error or conflict shows a persistent notice and a `beforeunload` prompt; the error notice offers "Save file". Why: closing a tab that could not save lost work silently.
- "Map follows the routes" is stored per poster in the prefs store (`poster-ui:<id>`), kept beside each undo step, and also refits on label size or visible-label changes. Why: guessing it on open from the label-padded fit turned it off after reloads.
- Opening another poster (import, reload of a conflict) first saves an edit still waiting for its save. Why: an edit less than 700 ms before an import was lost.
- Route list badges show the poster's color for routes on the poster, the feed's color otherwise, else an outlined badge; auto colors (`autoRouteColor`) skip palette colors within CIE76 ΔE 20 of a color already on the poster. Why: badges promised colors the poster did not use, and auto red sat beside U2's red.
- "Reset label" compares against and resets to the cleaned default (`defaultLabelText`: the data layer's `stopLabels` over the stop's route); an emptied label goes back to that default. Why: the button showed on nearly every stop and restored "(Berlin)"; empty labels drew nothing.
- Upload sticker URLs are made once per image and revoked only when no sticker uses them. Why: every add or flip re-read every image.

## Phase 4 · S security and data fixes

- Upstream calls (not requests) are charged to the client (30 burst, 1 per 30 s, a fifth of the day), to everyone (60 burst, 1/s) and to a daily budget (`TRANSITLAND_DAILY_BUDGET`, default 300); a spent day answers 503 with a notice until midnight UTC. Why: one `/api/routes` miss is up to 25 calls, and the free plan allows 10,000 a month.
- Rate-limit keys come only from headers our proxy wrote (`TRUST_PROXY`: `vercel` by default on Vercel, a hop count, or `none` = one shared bucket); IPv6 by /64. Why: a client-sent X-Forwarded-For first hop is attacker-chosen.
- Server caches and limiter maps are LRU by bytes; a cached answer is validated and serialized once. Why: one route can be 1,000× another; zod on every hit cost CPU.
- Nonce CSP via `src/proxy.ts`, all pages rendered per request (`await connection()` in the root layout), no `'unsafe-inline'` for scripts; static files get a no-inline policy. Why: the pages are small client shells, so per-request rendering is cheap; hashes would need a fragile post-build step.
- `z.config({ jitless: true })` in `src/instrumentation-client.ts`. Why: zod's `new Function` probe was reported as a CSP violation on every page; eval was never allowed anyway.
- A credit we could not complete ends with "Check the data license before printing: <transit.land link>", is kept 5 minutes on the server and sent `private, no-store`. Why: a degraded credit was cached for a day and printed on posters.
- Live status is retried with a backoff; only a definite answer is kept; one caller's abort affects only that caller. Why: one failed check turned live data off for the session (UX M8, M9).
- The Berlin sample files are offered under ODbL 1.0 (their contents from DELFI and VBB stay CC BY 4.0); the London credit carries the OGL v3.0 statement and the BODS reg. 16 statements. Why: ODbL share-alike and the BODS conditions (details in `public/samples/ATTRIBUTION.md`, `docs/v2/notes/fix-security.md`).

## Fix · M map and poster

- `fitPosterView` keeps every visible label inside the map box, each in the spot that sticks out least; margin 3.5 % of the box's shorter side; label widths estimated per character. Why: the fit is deterministic before and after fonts load, and `isFittedView` stays stable.
- The map box already had the layout's aspect; an empty band on portrait paper is the network's own shape (Berlin U-Bahn ≈ 1.6:1), so `suggestOrientation()` offers the other orientation instead. Why: stretching the box would break the layouts.
- `suggestOrientation` compares printed size (not zoom), weighs the layout, and suggests only at ≥ 1.25×. Why: portrait and landscape have different millimetres per poster unit; classic landscape keeps a short map strip.
- One stop shows 1.2 km across the map's shorter side; across the antimeridian longitudes are unwrapped at the widest empty arc before fitting. Why: a single stop had no extent; Pacific routes fitted the long way round.
- Label obstacles are stickers (turned rectangles, separating-axis test) and every filled box or text the layout paints over the map, built by `labelObstacles(frame, stickers, pxPerUnit)` for both screen and export. Why: labels sat under stickers and cards.
- Labels keep clear of half the drawn line width and try the four corner spots before touching a line; a label that fits only on a line is still drawn there. Why: labels sat on the U2 line; hiding stations on one-line posters is worse.
- Below 4.5 CSS px the editor still draws labels (down to 2 px) and `MapStatus.labelsTooSmall` is true; thumbnails leave them out, the export prints them full size. Why: tiny labels can still be seen and grabbed.
- Stops off the map are not placed and not counted in `labelsHidden`. Why: they are not hidden, just outside.
- The braid fallback (`PosterLinesLayer`) draws stops, labels, picking and drags; only an error from the `routes` layer means braid failed. Why: the plain-line fallback lost labels and drags (UX M11).
- Mapbox tokens are checked once per token and page (`GET styles/v1/mapbox/light-v11`): 401/403 rejected for the session, network errors and 5xx asked again, `sk.` rejected without a request; Mapbox styles are offered only for an accepted token, and a Mapbox poster with a bad token draws its fallback color with no Mapbox credit. Why: the old token is revoked and drew a broken map.
- The map and the legend both draw `route.color` from the document; the color mismatch was the editor's routes list. Why: one source of truth for colors.
- The swiss badge shortens long names to initials (`H&C`) or three letters; a poster of several lines uses the accent color. Why: names were cut at six characters; the first line's color misrepresented the rest.
- Smaller fixes: interchange capsules square to the line; leaders follow zoom; a drag re-snaps only the dragged stop; a cancelled touch drag is forgotten; a dropped stop is stored on its line; tile errors clear on the next idle; a paper-color change rebuilds only a faded street map. Why: review items (UX M12, Low 2–5, 16, 17).
