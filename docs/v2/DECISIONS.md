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
- CSP lives in `next.config.ts` headers (built in `src/security/headers.ts`) with `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`, no nonce. Why: a nonce needs a proxy and makes every page dynamic; revisit in phase 4. `'wasm-unsafe-eval'` is required by transit-braid. (superseded: a nonce CSP via `src/proxy.ts` is in place, with no `'unsafe-inline'` for scripts; see Phase 4 · S)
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
- Lines are deduped by mode + short name + long name (case-insensitive); the most common Onestop id, then the lowest numeric id, is kept. Why: London lists each line once per timetable plus short variants (27 records → 11 lines, verified live). (the London sample is gone since 2026-12-09; live London through Transitland still works)
- Geometry: invalid points and repeats dropped, identical lines (either direction) dropped, longest line first, capped at 32 lines / 20,000 points; `toPosterRoute` keeps only the longest line. Why: braid takes one LineString per route (braid report §5); the poster stays small; stops are sorted along that same line.
- Stops are sorted by projecting onto the longest line (local flat projection). Why: feeds list them in id order.
- Search results carry a generic credit; `/api/network` reads the GTFS feeds' license records (cached a day) and builds the real one (feed attribution text, else "Data: <name or license host>, <SPDX>", plus "Via Transitland (transit.land)."). Why: reading licenses for every search result would cost many upstream calls; the poster's network must come from `getNetwork`/`useNetwork`.
- Samples are normalised at build time by `src/server/samples/convert.ts` (the live proxy's functions) into `public/samples/` (`index.json` + four files) and served as static files; `generate.test.ts` regenerates them only with `SAMPLES_SOURCE`, `samples.test.ts` checks them on every run. Why: no normalisation code in the browser; `data` may not import `server`. (superseded: the bundle is now `index.json` + three Berlin files; London was dropped, answer 1)
- Server caches: per-kind LRU with TTL (search 1 h, network and feed licenses 24 h, route lists 12 h, routes 24 h, "not found" 10 min); identical in-flight questions share one upstream call. Responses `public, max-age ≤ 3600, s-maxage` (search 1 h, routes 6 h, route data 24 h); errors `no-store`. Why: the free tier has a monthly cap.
- Rate limits (in memory, per process): 60-request bursts then 1/s per client address (`X-Forwarded-For` first hop, else `X-Real-IP`), and the same budget for all upstream calls together. Why: stop a runaway client; protect the monthly quota. (superseded: the client's upstream limits are now 60 burst, 1 per 10 s, 40 % of the day, and off under `pnpm dev`; see answer 24)
- Upstream fetch: 15 s timeout, 20 MB answer cap, `redirect: 'error'` (a redirect would carry the apikey header elsewhere), allow-listed endpoints and params only; logs name the endpoint, never the URL, params or key.
- `import 'server-only'` in `src/server/transitland-key.ts` and `src/server/context.ts` without adding the `server-only` package; tests stub it with `vi.mock`. Why: Next resolves it itself (verified with `next build`), so no new dependency.
- Client: the live provider keeps finished answers in small bounded maps (on top of the HTTP cache); requests in flight are not shared, so each caller can cancel its own.
- One station rule for the whole app: `toPosterStops` merges a station's platforms and `mergePosterStops` merges interchanges across routes when stops have the same base name (without "(Berlin)", "Bhf", "… Station") within 250 m; platforms sit at their midpoint, keyed by the first one's id. Labels drop a qualifier at least 60 % of a route's stops repeat; street names are never cut. Why: one station with every route id is what braid and "interchanges only" need (the editor's own name-only matcher was replaced by this at integration). (superseded: the prefix rule also merges stops with different names within 300 m; see Owner answers, answers 7 and 25)
- Route colors: the feed's color, else the first of 12 palette colors (`ROUTE_PALETTE`, each ≥ 4.5:1 against white or the default ink) not yet on the poster (`pickRouteColor`); badges use `routeBadgeColors`. Why: most feeds send no color (BVG buses and trams, all of London). (London was in the dropped sample; it still holds for live London)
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
- `/dev/poster` ships in every build (`noindex`, sample data only, `TRANSIT_LIFE_HIDE_DEV_PAGES=1` turns it off). Why: the map e2e runs against `next start`. (superseded: dev pages are off by default in production and `TRANSIT_LIFE_DEV_PAGES` replaces `TRANSIT_LIFE_HIDE_DEV_PAGES`, answer 19)
- Preview fixtures (`src/poster/dev/fixtures/`) are the four samples as poster documents, parsed with `parsePoster`. Why: `map`/`poster` may not import `src/data`. (superseded: three samples now; the London fixture is removed)
- No dependency or CSP change for the map: the CSP already had `'wasm-unsafe-eval'` and `worker-src 'self' blob:`.

## Phase 2 · C editor

- A hidden stop is `dot.shape: 'none'` with its label off; showing it resets `dot` to `null`. Why: `PosterStop` has no visibility flag, and keeping hidden stops in the document lets them come back without the network (offline, imported posters). (superseded: hiding sets `stop.visible: false`, answer 17; v1 posters are migrated)
- A route's stop order is computed, not stored: the poster's stops are projected onto the route's longest line. Why: after merging interchanges, the document order no longer follows each route.
- Flip without a schema field: a built-in sticker swaps to its mirrored file (`<id>-flipped.svg`, shipped beside each sticker); an upload is redrawn mirrored into a new asset. Why: `Sticker` has no flip field and `src/domain` is P1's; if `flipX` is added later, only `src/editor/stickers/flip.ts` changes. (superseded: `sticker.flipX` exists and the renderer mirrors the image, answer 17; `flip.ts` is gone)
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
- Mapbox in the export: `devicePixelRatio` is overridden while that map exists; the wordmark comes from Mapbox's own CSS. Why: Mapbox has no pixel-ratio option. Untested (token revoked). (still untested until the owner adds a new token, answer 2)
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
- `/dev/export` is a `noindex` test page like `/dev/poster`, hidden with `TRANSIT_LIFE_HIDE_DEV_PAGES=1`. Why: the e2e drives the exporter directly. (superseded: dev pages follow `TRANSIT_LIFE_DEV_PAGES`, answer 19)
- A hidden tab pauses the export (animation frames); the dialog says to keep the tab open. Why: browsers throttle hidden tabs.

## Fix · E editor (review fixes)

- The editor root is `position: fixed; inset: 0` and every scroll box (step panel body, inspector) is positioned. Why: visually hidden legends and inputs (absolute) stretched the page in the Style step.
- Below 1,180 px the inspector is a drawer column, below 900 px a sheet under the poster; both take their own space (the poster shrinks) and open on a selection or the top bar's Properties button. Below 640 px everything stacks and the editor scrolls inside its frame. Why: the inspector covered the poster on tablets; phones stay out of scope. (superseded: below 640 px the editor now opens view-only with a bigger-screen note, answer 16)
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

- Upstream calls (not requests) are charged to the client (30 burst, 1 per 30 s, a fifth of the day), to everyone (60 burst, 1/s) and to a daily budget (`TRANSITLAND_DAILY_BUDGET`, default 300); a spent day answers 503 with a notice until midnight UTC. Why: one `/api/routes` miss is up to 25 calls, and the free plan allows 10,000 a month. (superseded: client limits are 60 burst, 1 per 10 s, 40 % of the day, and none under `pnpm dev`, answer 24)
- Rate-limit keys come only from headers our proxy wrote (`TRUST_PROXY`: `vercel` by default on Vercel, a hop count, or `none` = one shared bucket); IPv6 by /64. Why: a client-sent X-Forwarded-For first hop is attacker-chosen.
- Server caches and limiter maps are LRU by bytes; a cached answer is validated and serialized once. Why: one route can be 1,000× another; zod on every hit cost CPU.
- Nonce CSP via `src/proxy.ts`, all pages rendered per request (`await connection()` in the root layout), no `'unsafe-inline'` for scripts; static files get a no-inline policy. Why: the pages are small client shells, so per-request rendering is cheap; hashes would need a fragile post-build step.
- `z.config({ jitless: true })` in `src/instrumentation-client.ts`. Why: zod's `new Function` probe was reported as a CSP violation on every page; eval was never allowed anyway.
- A credit we could not complete ends with "Check the data license before printing: <transit.land link>", is kept 5 minutes on the server and sent `private, no-store`. Why: a degraded credit was cached for a day and printed on posters.
- Live status is retried with a backoff; only a definite answer is kept; one caller's abort affects only that caller. Why: one failed check turned live data off for the session (UX M8, M9).
- The Berlin sample files are offered under ODbL 1.0 (their contents from DELFI and VBB stay CC BY 4.0); the London credit carries the OGL v3.0 statement and the BODS reg. 16 statements. Why: ODbL share-alike and the BODS conditions (details in `public/samples/ATTRIBUTION.md`, `docs/v2/notes/fix-security.md`). (the London credit and BODS statements went with the London sample on 2026-12-09, answer 1)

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
- The swiss badge shortens long names to initials (`H&C`) or three letters; a poster of several lines uses the accent color. Why: names were cut at six characters; the first line's color misrepresented the rest. (this stays the automatic text; Style can override it, answer 20)
- Smaller fixes: interchange capsules square to the line; leaders follow zoom; a drag re-snaps only the dragged stop; a cancelled touch drag is forgotten; a dropped stop is stored on its line; tile errors clear on the next idle; a paper-color change rebuilds only a faded street map. Why: review items (UX M12, Low 2–5, 16, 17).

## Owner answers · 2026-12-09

Decision, then why. How each was built is in the sections below.

- Drop the London sample; keep the three Berlin samples (files, fixtures, attribution, tests); live London via Transitland stays (answer 1). Why: owner's choice.
- Keep the Mapbox path; the owner adds a new token to `.env.local` and it is tested once it is in (answer 2). Why: owner's choice.
- Paid prints and Mapbox selling rights: decide later (answer 3). Why: owner's choice; v1 has no payments.
- Live BVG keeps VBB (real colors) and credits both feeds (answer 4). Why: owner's choice.
- Daily Transitland cap stays 300 (answer 5). Why: owner's choice; 300 × 31 fits the free plan's 10,000 a month.
- Rate limits and budget stay in memory; revisit before a public launch (answer 6). Why: owner's choice; the shared store is in TECH-DEBT.md.
- Interchanges: stops merge when one base name starts with the other, within 300 m; the user can split them (answers 7 and 25). Why: owner's choice; 150 m missed the Alexanderplatz bus/U2 pair (about 280 m apart).
- Stops off the drawn longest branch start hidden, with a note, and the user can show them (answer 8). Why: owner's choice.
- One line width for v1 (answer 9). Why: owner's choice; per-route widths are a transit-braid feature request in TECH-DEBT.md.
- Labels: interchanges and terminals first, then the others in the free space; hidden ones still counted (answer 10). Why: owner's choice; automatic labels already work this way, to be verified on whole-network posters.
- A layout sets its preferred fonts unless the user picked fonts (`fontsChosenByUser`) (answer 11). Why: owner's choice.
- Labels that fit only over the line stay, drawn over the line with a halo as a last resort (answer 12). Why: owner's choice.
- Optional "Print shop" export: 3 mm bleed with crop marks, still RGB (answer 13). Why: owner's choice.
- The PDF keeps the image title with the invisible text layer; vector text is tech debt (answer 14). Why: owner's choice.
- The export matches the editor's lanes exactly: the editor passes braid's lines to the export (answer 15). Why: owner's choice.
- Tablet and up for v1; phones get a "best on a bigger screen" note and can view and export saved posters (answer 16). Why: owner's choice.
- Schema v2: `stop.visible` and `sticker.flipX`, with a migration of old posters; hidden stops still count toward the cap (answer 17). Why: owner's choice.
- Two tabs keep warn-and-choose (answer 18). Why: owner's choice.
- Dev pages are off by default in production, on in dev and tests, and a flag enables them (answer 19). Why: owner's choice.
- The Swiss badge text is editable in Style (automatic default, override field) (answer 20). Why: owner's choice.
- Keep the strict nonce CSP, pages rendered per request (answer 21). Why: owner's choice.
- Dense networks keep the current dot defaults (answer 22). Why: owner's choice.
- Keep the BVG recordings; the London recordings went with the London sample (answer 23). Why: owner's choice.
- No per-client limits under `pnpm dev` (the daily budget still applies); public per-client burst 60, refill 1 per 10 s, daily share 40 %; global limits and 300/day stay (answer 24). Why: owner's choice, after hitting the limits browsing BVG and then Dan.
- Hebrew/RTL map labels: bidi-js on deck.gl labels (screen and export) plus an open Hebrew font fallback; Arabic shaping is tech debt (answer 26). Why: owner's choice; deck.gl's TextLayer has no bidi, so labels were reversed.
- A route's city "for now": parse the Israeli long-name pattern into `city` and `endpoints` and show them in the route list; a generic nearest-city lookup is tech debt (answer 27). Why: owner's choice.
- RTL labels try left of the dot first (left, right, above, below); LTR is unchanged (answer 28). Why: owner's choice.
- Bug (answer 29): the export ignored the editor's map zoom; fixed, see "Bug: the export ignored the map's zoom" below. Why: owner's report, top priority.
- Export Preview: a thumbnail in the dialog and a link opening the PNG or PDF in a new tab (answer 30). Why: owner's choice.
- Decision review, kept as built: rewrite at the root (v1 stays on main), open fonts only, no accounts (IndexedDB + JSON import/export), the stack (Next 16, deck.gl over MapLibre, zustand, CSS Modules, oxlint/oxfmt), four quiet OpenFreeMap backgrounds with "Few" place names, the four layouts, route colors, auto titles, autosave + 100-step undo, the map following routes until the user pans, poster limits, export DPI defaults, server caching and rate limits, the dependency safety rules. Why: owner's choice.
- Stickers: keep the original set and add about 20 in the same style (landmarks, home, office, "we met here"). Why: owner's choice.
- When presenting decisions, always give the alternative and why ours is better. Why: owner's preference.
- UK Bus Open Data (BODS) stays hidden until the owner registers with DfT: BODS-only operators are left out of search, `/api/network`, `/api/routes`, `/api/route-geometry` and `/api/stops` answer 404 with a notice saying why, operators with other feeds keep (and credit) only those, and `TRANSITLAND_ALLOW_BODS=1` shows everything (`src/server/transitland/bods.ts`). A feed is BODS by its Onestop id `f-bus~dft~gov~uk` (checked live 2026-12-11: the only BODS feed, and the one sign in operator, route and feed records), and where the feed record is read (a network's credit) also by a URL on `bus-data.dft.gov.uk`; its license fields say nothing BODS-specific. Why: owner's choice (SI 2020/749 reg. 16(2) asks for registration first); going by URLs alone would cost one more upstream call per feed.
- Interchanges ignore the mode prefix: within the 300 m prefix rule, `sameStation` also compares names without a leading "U", "S", "S+U", "U-Bhf" or "S-Bahnhof" (baseName already drops a trailing "Bhf"/"Bahnhof"), so "U Alexanderplatz (Berlin) [Tram]" and "S+U Alexanderplatz Bhf" merge; the same-name 250 m rule is unchanged; the merged stop shows the name whose prefix names more modes, and its label unless the user renamed it (`moreComplete`); a lone "U"/"S" before a street word ("U St NW") is a lettered street, not a mode. Why: owner's choice; Washington's U St and S St stops two blocks apart must stay apart.
- Hebrew under a serif poster font falls back to Noto Serif Hebrew (`@fontsource-variable/noto-serif-hebrew` 5.3.0, OFL; 5.3.1 is under 5 days old): `withHebrewFallback` picks it for stacks whose generic family is `serif` (Playfair Display: framed's title, or any role a user gives it), and `loadFallbackFonts` loads both Hebrew files on screen and for the export. Why: owner's choice; Noto Sans Hebrew under a serif title did not match.
- Resolved by later work, so removed from QUESTIONS.md: CSP `'unsafe-inline'` (nonce CSP in place); "Mapbox is untested, offered whenever the variable is set" (the token check offers Mapbox styles only for an accepted token); London sample license and BODS registration for the sample (sample dropped; registration still matters for live UK data, kept open); contract wish for `src/domain/geo.ts` and keeping `basemap.ts` in step with `tiled-basemap.ts` (TECH-DEBT.md); sample network names (the "Sample data" badge was done at integration); rate limits vs the plan (answer 5); several server instances (answer 6).

## Owner answers · app side (schema, editor, map, export)

- `POSTER_SCHEMA_VERSION` is 2; `migrate()` runs one step per version (`MIGRATIONS[v]`). Why: later versions add a step instead of a special case.
- `stop.visible` is optional, missing = shown (`isStopVisible()`). Why: `src/data/to-poster.ts` builds stops without it, and a required field would break its types.
- v1 to v2: a stop with a `none` dot and its label off becomes `visible: false`, `dot: null`, `label.visible: true`; every other stop gets `visible: true`; a `none` dot with its label on stays a label-only stop. Why: old posters look the same.
- Hiding a stop only sets `visible: false`; its dot and label stay as they were. Why: showing it again restores it.
- `sticker.flipX` is optional (missing = false); the renderer mirrors the image inside the rotated box, so the handles do not flip. Why: no mirrored files needed.
- v1 mirrored copies (`heart-flipped`, mirrored uploads) stay with `flipX: false`; no new sticker gets a `-flipped` file; `flip.ts` and the upload "mirror" option are gone. Why: old posters keep their pixels.
- On migration `fontsChosenByUser` is true when the v1 fonts differ from v1's defaults (Bebas Neue + Inter). Why: other fonts were picked by someone.
- Also optional in v2: `stop.offLine` (answer 8) and `text.badgeText` (answer 20).
- `text.badgeText` is at most 8 characters, blank removes the field, the field shows for the Swiss layout only, and the export paints it from the same `computeFrame`. Why: one source for screen and print.
- Each `LayoutSpec` has `fonts`: classic and full-bleed Bebas Neue + Inter, Swiss Archivo + Inter, framed Playfair Display + Inter. Why: the open set had no serif; Playfair is OFL (`@fontsource-variable/playfair-display` 5.3.0, as 5.3.1 is under 5 days old).
- The body font stays Inter everywhere; any font pick sets `fontsChosenByUser`, and the Fonts section then offers "Use them" to clear it. Why: labels must stay legible, and user choices are never overwritten.
- `addRoute(poster, route, stops, offLineStopIds?)` hides and marks (`offLine: true`) new stops listed in `loadPosterRoute().offLineStopIds`; stops already on the poster are left alone. Why: a stop the poster already has must keep its visibility.
- The Stops step's note counts stops with `offLine && !visible`, and "Show" shows only those. Why: a stop the user hid stays hidden; `offLine` is stored so the note survives a reload.
- Known gap: a branch stop of route A that route B's drawn line passes through stays hidden when B is added (the merge is in `mergePosterStops`).
- Lane parity: `PosterBraidLayer` reports its lines with the routes, zoom and pixel widths they were made for; the editor keeps the latest (`screenLanes`) and the export takes them as `ExportOptions.lanes`. Why: braid takes no lane order, so the lines themselves are reused.
- The export draws those lanes when the routes and the `width × 2^-zoom` scale match; otherwise it calls braid itself and warns the order may differ; a report is skipped while a newer braid call runs. Why: never pair old lines with new inputs.
- Print shop: bleed 3 mm, slug 10 mm (page = trim + 20 mm each way), crop marks 0.25 pt black from 4 to 9 mm off the trim, still RGB. Why: marks must stay clear of the bleed.
- The paper color fills trim + bleed; the map runs into the bleed only where its box meets the trim; its view and labels stay those of the trim box; frame text keeps 3 mm inside the trim (full-bleed's credit strip grows inward). Why: the poster is the same as without bleed.
- Print-shop PDF: MediaBox = page, TrimBox = paper, BleedBox = paper + 3 mm; the PNG gets a `Comment` chunk naming the trim; file names end in `-bleed`; the Mapbox logo stays inside the trim. Why: print shops read these boxes.
- `devPagesEnabled()`: `TRANSIT_LIFE_DEV_PAGES=1` on, `=0` off, else on unless `NODE_ENV=production`; the Playwright web server and CI set it. Why: dev pages off in production; a server reused on port 3100 must be started with it.
- Below 640 px the editor opens view-only (name, save status, Save file, Export, a note, the poster); "Edit anyway" brings back the stacked editor. Why: answer 16; the Vitest browser page is set to 1280 × 800 because its default is 414 px.
- Twenty more built-in stickers in the set's style, with no mirrored copies; a test checks each has a small SVG with no script, links or outside images. Why: flips are a transform now.
- Routes step: the data layer's optional `endpoints` replaces the long name, `city` follows the mode, and the filter matches the city (`src/editor/route-text.ts`, read defensively); Hebrew pieces get `dir="auto"` and their own ellipsis. Why: answer 27; the cut falls at the end of their reading direction.
- Bug: the export ignored the map's zoom. deck.gl sets `isZooming`/`isPanning` on a wheel or key zoom and clears them only when a transition ends; none ran, so `PosterMap` held the view report forever. Fix: only `isDragging` holds the report; the 250 ms settle timer already waits for zoom; `e2e/editor-export-view.spec.ts` covers it. Why: the export and autosave used the old view.
- After an export the dialog shows a 360 px thumbnail (painted from the same bands, as a data: image) and a "Preview" link opening the blob in a new tab; closing the dialog revokes the URL. Why: top-level navigation is not limited by our CSP, and `img-src` allows data:.

## Owner answers · data side

- Removed with the London sample: `public/samples/london-underground.json`, its index entry and attribution, the London plan and BODS terms in `convert.ts`, two London recordings, the dev fixture and its `SAMPLE_IDS` entry; the dev preview's `framed` showcase uses `berlin-bus`. Why: answer 1.
- Tests keep their intent on BVG data (dedupe from U1/U2 records, a blank short name, tram M10 without a color) plus a small synthetic "X Station" + "X Underground Station" case; `samples.test.ts` also checks `public/samples/` ships no JSON the index does not list. Why: live UK feeds still name stations both ways.
- `e2e/editor-network.spec.ts` switches between a stubbed live London network (`page.route` on our `/api/*`) and the BVG sample. Why: it covers picking a live network end to end.
- `sameStation` (`src/data/to-poster.ts`): equal base names within 250 m, or one base name starting with the other within `PREFIX_MERGE_METERS` (300 m). Why: answers 7 and 25.
- `baseName` also drops DELFI's bracketed notes ("[Tram]", "[Pos 7 Endstelle]"); the shorter base name must be at least 4 characters and the longer must continue after a word boundary. Why: "u kurfürstendamm" must not start with "u kurfürsten".
- A route's stops are compared with the first stop of each station, not chained; a merged stop keeps the existing place and label, and the shortest label wins within one route. Why: a street of "Hauptstr./…" stops must not collapse into one.
- Not merged: "U Alexanderplatz (Berlin) [Tram]" with "S+U Alexanderplatz Bhf" ("u" and "s+u" differ) (superseded: the prefix rule ignores the mode prefix since 2026-12-11, see Owner answers · 2026-12-09), Breitscheidplatz with S+U Zoologischer Garten (no shared name, 264 m), and names just past 300 m (312 m, 303 m). Why: ignoring the mode prefix would also widen the same-name rule; open in QUESTIONS.md.
- `offLineStopIds(route, stops)` returns the poster stops with no platform within `OFF_LINE_METERS` (60 m) of the route's longest line, in route order; `loadPosterRoute()` returns it as `LoadedRoute.offLineStopIds`. Why: ids beside the stops keep `PosterStop[]` unchanged.
- On the bundled sample no U-Bahn stop is off its line, buses have 0 to 4, trams many (M5 38 of 79), mostly branches and depot runs; M10's longest line misses its Warschauer Str. end. Why: Transitland lists every stop any trip serves; the note and "Show" cover it.
- Per-client upstream limits are 60 burst, 1 call per 10 s and 40 % of the day (120 of 300); everyone's bucket (60 burst, 1/s), the per-client request limit (60 burst, 1/s) and the daily budget are unchanged; one client's burst may use everyone's burst. Why: the owner hit the limit browsing BVG and then Dan (up to 25 pages per route list).
- On `pnpm dev` the API skips the per-client request limit, upstream bucket and daily share; everyone's bucket and the daily budget apply; `isDevServer()` reads `process.env.NODE_ENV`, which `next build` replaces, so it cannot switch on in production; `/api/status` also says `clientLimits` and e2e asserts it is true. Why: development must not hit the public limits.
- `routeEnds(longName)` (`src/data/route-city.ts`) reads the Israeli pattern strictly (one `<->`, the destination side ends in `-<digits>`, the city after the last hyphen); `ListedRoute` adds optional `city` and `endpoints`, computed in the browser from `longName`. Why: `RouteSummary` is in `src/domain`, and the client's zod parse would drop extra server fields.

## Right-to-left text (Hebrew)

- Reorder only where the renderer has no bidi: deck.gl's TextLayer (stop labels in `src/map/stop-layers.ts`, used by screen and export). Why: DOM text, SVG and canvas `fillText` already get bidi from the browser.
- The export's frame painter sets `ctx.direction = 'ltr'`. Why: the DOM frame's direction; before, it depended on where the canvas sat.
- `toVisualOrder(text)` (`src/text/bidi.ts`, bidi-js) takes the direction from the first strong character, keeps graphemes whole, mirrors brackets, reorders each line alone, returns strings with no RTL unchanged, and memoizes 2,000 strings. Why: niqqud and emoji must stay whole; Latin labels cost nothing.
- Placement measures the visual string (`placeLabels` gets `measure(toVisualOrder(text))`); `PlacedLabel.text` stays logical. Why: the editor never sees a visual-order string.
- RTL labels (first strong letter RTL, like `dir="auto"`) try left, right, above, below, then the left corners first, in `candidateSpots` (`src/map/labels.ts`); hand-placed labels keep their anchor. Why: answer 28.
- Font: `@fontsource-variable/noto-sans-hebrew` 5.3.0 (OFL, variable) (serif stacks get Noto Serif Hebrew since 2026-12-11, see Owner answers · 2026-12-09); `withHebrewFallback(family)` puts it right after the poster font in `labelStyleFor` and `computeFrame`; `src/domain/fonts.ts` is unchanged. Why: a system Hebrew font would differ by machine; 5.3.1 is under 5 days old; Rubik and Heebo were the alternatives.
- `loadFallbackFonts()` always loads the 12 KB Hebrew file (in `useFontsReady` and `loadPosterFonts`), even for posters with no Hebrew. Why: simpler than tracking which texts need it.
- Arabic is reordered but not shaped (TECH-DEBT.md). Why: deck.gl draws each character alone.
- New module `src/text/` (pure apart from `document.fonts`, imports only `bidi-js`); `vitest.config.ts` lists `bidi-js` in `optimizeDeps`. Why: ARCHITECTURE.md §2 and §3 should list it.
- The editor's font-picker previews and the home thumbnail's SVG title still use `FONTS[id].family`. Why: they are UI, not the poster.

## Security and data (notes folded in)

- A spent day answers 503 `unavailable` with a notice and `Retry-After` until midnight UTC; cached answers and the samples still work; the client shows the server's message and no longer turns live data off. Why 503, not 429: the client did nothing wrong.
- A client's own upstream limit answers 429 with `Retry-After`. Why: that one is the client's doing.
- Route lists are cached page by page (one hour), so a list cut short by a limit resumes where it stopped. Why: one miss is up to 25 calls.
- Limiter buckets are a fixed size plus their key (1 MB per limiter), in-flight questions are capped at 256 per cache, the browser's caches are bounded by bytes, and the caches hold about 100 MB of JSON together. Why: no unbounded server maps.
- With `TRUST_PROXY=none` everyone shares one bucket (a warning is logged once in production); IPv6 is grouped by /64 and IPv4-mapped addresses become IPv4. Why: Next keeps a client-sent X-Forwarded-For, and a route handler cannot see the socket.
- The nonce CSP sends `script-src 'self' 'nonce-<128 bits>' 'wasm-unsafe-eval'`, replaces any client-sent policy, uses no `'strict-dynamic'`, keeps `style-src 'unsafe-inline'`, and gives static files a no-inline policy that also governs the workers. Why: `/` and `/editor` are small client shells, hashes would need a fragile post-build step, and styles cannot run script.
- A credit is incomplete when a license lookup failed, a feed has no terms, the operator has more than 5 feeds, or the text was cut to 500 characters; with no credit required the operator is named ("Data: MTA New York City Transit."). Why: UX M10.
- `/api/status` is retried at 0.5 s and 1.5 s, runs without a caller's signal, answers `unreachable` with its own notice on failure, and only our own `{code:'unavailable'}` body means unavailable. Why: UX M8, M9; a platform's HTML 503 is an upstream error.
- Client calls time out after 60 s, and a body that breaks off says "The connection dropped". Why: UX Low 22.
- Berlin files are ODbL 1.0 (share-alike for the OSM-derived shapes), their other contents stay CC BY 4.0, and the repo plus `convert.ts` makes the derived database available. Why: `public/samples/ATTRIBUTION.md`.
- Deployment: on Vercel nothing to set; behind your own proxy set `TRUST_PROXY` to the proxy count; all meters are per process, so with several instances the real cap is instances × budget (keep `TRANSITLAND_DAILY_BUDGET` low until the shared store). Why: answer 6.
- The credit line (`posterAttribution`) must never be cut, ellipsized or hidden at any paper size or layout; credits can be 500 characters, so wrap them. Why: ODbL produced works must carry the OSM notice, and the "Check the data license" note is at the end.
- Suggestions left open: the inspector could show a "Check the data license" credit as a warning, and `.env.example` could list `TRANSITLAND_DAILY_BUDGET` and `TRUST_PROXY`. Why: they belong to the editor and orchestrator.
- Not done: UX M3 (centring on a picked network needs a bbox in `NetworkSummary`), UX Low 5 (needs the original position in the schema), Low 3 (platform averaging across 180 degrees), Low 21 (data-side label cleanups) and Low 22's O(n²) stop merge. Why: the security work landed first.

## Start-up configuration check · 2026-12-29

- The server checks its environment once at start-up (`src/instrumentation.ts` → `src/server/env.ts`, Zod) and refuses to serve when a set value is invalid: Next logs every problem; `next dev` then stops and `next start` answers 500 to every request. Every variable stays optional; blank counts as not set. Why: the readers fall back to a default on a bad value, so a typo such as `TRUST_PROXY=yes` silently shared one rate-limit bucket.
- `NEXT_PUBLIC_MAPBOX_TOKEN` must start with `pk.`. Why: Next sends `NEXT_PUBLIC_` values to every browser, so a secret `sk.` token would leak.
- Messages name the variable, never its value. Why: some values are secrets.
- Limit: the check sees the server's runtime environment. Next inlines `NEXT_PUBLIC_` values at build time, so the build's value is the one browsers get. Why kept: on one host both come from the same settings.

## A0 print check · 2026-12-29

- Keep the tiled export (deck.gl not interleaved, MapLibre or Mapbox under it). Do not switch to interleaved mode for print. Why: the old app's print test (closed PR #22, 2026-12-28) found that Chrome halves the second of two poster-sized canvases (deck.gl at 146 dpi at A0); only one interleaved canvas gave 300 dpi. v2 never makes a poster-sized canvas: it draws the map in tiles and paints the poster in bands (`src/export/plan.ts`), so that limit does not apply.
- Measured on v2 (`/dev/export`, Berlin U-Bahn, classic layout, A0 at 300 dpi, production build, Chrome with the GPU, Apple M4 Pro, WebGL max texture 16384): 9933 × 14043 px (300 dpi), 12 map tiles, no warnings, lines and stop dots sharp at 1:1. The Mapbox row needed a temporary local change to `/dev/export` (see TECH-DEBT, "`/dev/export` cannot test Mapbox").

  | Background            | PDF             | PNG             |
  | --------------------- | --------------- | --------------- |
  | OpenFreeMap positron  | 11.4 MB, 9.1 s  | 11.4 MB, 9.3 s  |
  | Mapbox light          | 10.9 MB, 9.9 s  | 10.9 MB, 8.2 s  |

- Text stays raster in the PDF (labels by deck.gl, frame text painted on canvas, the title with an invisible text layer). The old test advised HTML text over the map so text stays vector; v2's export does not use HTML. Why kept: at 300 dpi text is sharp; vector text is the existing tech-debt item "PDF title as vector text".
- Software WebGL (SwiftShader, no GPU) allows 8192 px per side; v2's device limits (`src/export/limits.ts`) already measure this and lower the DPI.

## Hosting · 2026-12-29

- Production runs on Firebase App Hosting (`apphosting.yaml`, steps in `DEPLOY.md`). Why: owner's choice (2026-12-28); the Vercel integration will be disconnected.
- One instance (`maxInstances: 1`), scale to zero, 1 CPU, 1 GiB. Why: the rate limits and the daily budget are per process; the caches need room.
- The Transitland key is a runtime-only secret; the Mapbox token is a secret available to the build and the runtime. Why: the key never reaches a bundle; no token is in git (Next inlines the public token at build time).
- `TRUST_PROXY=none` on App Hosting for now. Why: the number of proxies in front of Cloud Run is not documented, and a wrong hop count lets a client pick its own rate-limit bucket.
- No `TRUST_PROXY=vercel` mode (removed 2026-12-29). Why: the app left Vercel, and the mode trusted headers that only Vercel's edge writes; set anywhere else, clients could fake their address. A stale `vercel` value now fails the start-up check.
- A client the server cannot tell apart (`none`, or a missing or bad header) gets no per-client limits; only everyone's bucket and the daily budget apply. Why: one shared bucket let one script block every user and capped the site at the per-client daily share (security check, 2026-12-29).
- `/api` refuses requests that browsers mark cross-site or same-site (403), and sends `Cross-Origin-Resource-Policy: same-origin`. Why: another site could otherwise make its visitors spend the Transitland budget, each under a fresh address.
- `pnpm prepare` skips `lefthook install` outside a git checkout. Why: lefthook exits 1 there, which would fail `pnpm install` in a build from a source copy.

## Mapbox dropped · 2026-12-29

- Production has no Mapbox backgrounds: no `NEXT_PUBLIC_MAPBOX_TOKEN` in `apphosting.yaml`, so the app offers only OpenFreeMap and plain backgrounds (`basemapChoices` needs an accepted token). Why: Mapbox wrote (2026-12-29) that its self-serve terms allow only interactive display in the app: no PNG or PDF export, no print, no sale of physical products. Those rights need a custom agreement from five figures a year. This answers the questions "Selling prints with a Mapbox basemap" and "New Mapbox token".
- The Mapbox code, the `mapbox-gl` package and saved Mapbox posters are removed or moved to OpenFreeMap in the next round. Why: small PRs; go-live does not wait.
- OpenFreeMap: commercial use is allowed (openfreemap.org FAQ). Prints carry "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" (OpenMapTiles and OpenStreetMap parts required). One A0 export at 300 dpi loads about 10–16 vector tiles (about 1 MB), far under the terms' 3,000 tiles and 50 MB per download. The terms do not mention selling prints; the owner chose not to ask.

## Mapbox removed · 2026-12-29

- The Mapbox code, the `mapbox-gl` package, the unused `@deck.gl/mapbox` package and `NEXT_PUBLIC_MAPBOX_TOKEN` are gone. Backgrounds are `plain` and `openfreemap` only. The CSP allows only the OpenFreeMap tile host. Why: Mapbox's self-serve terms forbid export, print and sale, and the product sells printed posters ("Mapbox dropped" above).
- Poster schema version 3 has no `mapbox` basemap. Opening a version 2 file moves a Mapbox background to OpenFreeMap: `mapbox/light-v11` → `positron`, `mapbox/dark-v11` → `dark`, `mapbox/streets-v12` → `liberty`, any other style → `positron`. It keeps `fallbackColor` and `labels` and gets no `tone`, so the style's default applies. Why: the closest look per style; a saved poster still opens, and a file never fails only because of its background.
- A version 3 file with a `mapbox` basemap is invalid. Why: only an old file can hold one, and the migration handles those.
- `Referrer-Policy: strict-origin-when-cross-origin` stays. Why: it is a sane default (tile hosts get the origin, never the page's path); Mapbox's URL-restricted tokens no longer matter.

## Data terms · 2026-12-29

- Every live credit ends "Via Transitland (transit.land/terms)." Why: Transitland's terms (updated 2025-05-09) ask for the name "Transitland" and, in print, the URL of https://www.transit.land/terms, clearly visible. Posters saved before this keep their old credit until their network loads again.
- The daily budget stays 300. Why: the owner's key is on Pay As You Go (commercial use; 10,000 REST calls a month included, then billed per 1,000). The free Explorer plan is non-commercial (5,000 a month), so it cannot serve the shop.
- Server caches of Transitland answers (hours) and the CDN `s-maxage` stay. Why: Interline's Terms of Service (interline.io/legal/terms) license the content to integrate into apps and to "create and distribute maps … for use by your end users"; they forbid making it available standalone or in a competing service, and say nothing against caching. Our cache serves it only inside the app.
- Before the shop launches: an end-user Terms of Use that disclaims our data suppliers' liability (Interline's terms require it), a Privacy Policy, and a check of each feed's license flags (commercial use, derived products). Why: the terms make each feed's license our job.

## Several systems per poster · 2026-12-29

- Poster schema version 4: `networks` (a list, at most 6) replaces `network`, and every route has a `networkId`. One poster can mix lines from several transit systems, such as BVG U-Bahn and S-Bahn Berlin. Why: the owner wants posters of one place, and a place is often served by more than one operator.
- A network's key is its `id` alone, not (`source`, `id`). Networks are unique by id, and a route stores only `networkId`. Why: sample ids end in `~sample`, so a sample and a live network never share an id, and the app already routes every call by the id alone (`src/data/app-provider.ts`).
- Opening a version 3 file: `network` becomes `[network]`, or `[]` when it was null; every route gets that network's id. A version 3 file with `network: null` and routes gets `UNKNOWN_NETWORK` (`o-0-unknown`, credit "Transit data: source not recorded."). Why: the app could not make such a file (a route needs a picked network), but a file edited by hand can be one; the poster still opens and keeps its routes. Dropping the routes would lose the user's work.
- The data credit is one helper, `networkCredit` (`src/poster/content.ts`). It credits only the networks with at least one route on the poster; a poster with no routes credits all its networks. Each network gives its own credit, or "Transit data: <name>, via Transitland" when it needs none. The same text is printed once. The screen, the export, the PDF subject and the text fitting all use it, through `posterAttribution`. Why: credit only the data that is drawn, and still show a credit while the user picks a network before any route.
- Picking a network (`addNetwork`) puts it last in `networks`; the last one is the current network (`currentNetwork`), which the Network and Routes steps showed (since 2026-12-30: Place and Lines, see below). A network already there moves last with its fresh credit. Networks with no routes go. Routes of other networks stay. Why: today's one-network flow works as before, and a second network adds to the poster instead of wiping it, so the switch confirmation is gone.
- Removing a route (`removeRoute`, also Delete) removes its network when no route of that network is left, unless it is the current network. Why: an unused network should not stay on the poster, but the current one must stay so the Routes step still lists its routes and an empty poster keeps its credit.
- At most 6 networks (`POSTER_LIMITS.networks`); the Network step says so when a 7th is picked. Why: the credit names every system, and with 6 long license texts it already fills the bottom strip of a small print; more would not fit legibly.
- The Style step's "Network colors" reads the current network's route list only; routes of other networks keep their colors. Why: small change in this round; the new "Place → Lines" picker (a later PR) will rework this.
## Place search and area systems · 2026-12-29

- Place search uses the Geoapify Autocomplete API (`/v1/geocode/autocomplete`). Why: the free plan allows commercial use in production with attribution, 3,000 requests a day and 5 a second (geoapify.com pricing FAQ, 2026-12); the terms say "Geoapify attribution is mandatory" on the free plan, plus OpenStreetMap. The Terms page is narrower ("with some limitations, please contact us"); see QUESTIONS.md.
- The browser never calls Geoapify: `GET /api/places?text=&lang=` proxies it with the server-only `GEOAPIFY_API_KEY`. Geoapify takes the key only as the `apiKey` query parameter, so the client (`src/server/geoapify/client.ts`) never logs a URL, refuses redirects, drops error bodies unread, and allows one host, one endpoint and a parameter list. Why: the key must not leak; a browser key would be public.
- Every answer carries `attribution: "Powered by Geoapify · © OpenStreetMap contributors"`; the picker must show it beside the results. Why: the free plan's terms.
- Place search has its own budget: `GEOAPIFY_DAILY_BUDGET` (default 2,500 a day, under the 3,000 credits), everyone's bucket 5 a second, and the same per-client limits and `SHARED_CLIENT` rule as Transitland (60 burst, 1 per 10 s, 40 % of the day). Its refusals have their own messages. Why: one Geoapify request is one credit; Transitland's budget must not pay for it.
- Without a Geoapify key `/api/places` answers 503 `unavailable` ("Place search is unavailable … move the map by hand"); the Transitland routes do not depend on it. Why: like the Transitland key, it is optional.
- Kept result types: `city` → city (town when its `category` says town, village or hamlet), `district` → district, `suburb` → neighbourhood, `county` → region. Dropped: street, amenity, building, postcode, unknown, state, country. We ask for 20 results without Geoapify's `type` filter and keep at most 6. Why: `type` takes one value, and `type=city` would drop districts and suburbs; states and countries are bigger than a poster's map. Not tested against the live API yet (no key); the fixture is built from the documented shape.
- Place search input: 2 to 80 characters after trimming and collapsing spaces, letters of any script; `lang` is an optional 2-letter code. Cache key: the text in lower case plus `lang`, 24 h on the server and in shared caches. Why: autocomplete repeats the same prefixes; names do not change often.
- `GET /api/area?bbox=west,south,east,north` lists the transit systems in the visible map. Input: four numbers, longitude −180 to 180, latitude −85 to 85, west < east, south < north, at most 1° each way (else a 400 that says to zoom in). The box is rounded outward to a 0.01° grid; the rounded box is the server cache key (24 h) and the Transitland `bbox`. Why: nearby views share one entry and one call; 1° covers a big city.
- Transitland `/operators?bbox=w,s,e,n` works (checked live 2026-12-29 for central Berlin: 33 operators, one page, no `meta`). It returns every operator with an agency whose service area touches the box. We read up to 3 pages of 100 (each page charged to the Transitland budget) and keep at most 40 systems. Why: one call answers a city; `lat/lon/radius` was not needed.
- Scope rule (`src/server/transitland/area.ts`): the span is the larger side in km of the box around all of an operator's agency service areas. Long-distance: span over 500 km, or over 100 km with a long-distance route type (101, 102, 105 rail; 200, 201, 202 coach). Local: span up to 100 km. Regional: the rest, and operators with no service area. Sort: local, regional, long-distance; then the system whose service area covers more of the view first (10 % steps); then by name. Why: simple, and on Berlin it gives BVG, S-Bahn Berlin and DB Regio Bus Ost as local, NEB and DB Regio Nordost as regional, and DB Fernverkehr, Flixbus, FlixTrain and ÖBB as long-distance.
- Modes come from the agencies' `route_types` through `routeModeFromGtfs` (else `route_types_basic`); systems with no mode are dropped. BODS-only operators stay hidden unless `TRANSITLAND_ALLOW_BODS=1`, as in network search. Why: the same rules everywhere.
- Network ids also accept hand-picked operator ids with no geohash, such as `o-db~regio~nordost` and `o-db~fernverkehr`, when the name has no `-`. Why: Transitland has such ids; before, search and the area list dropped DB Regio and DB Fernverkehr.
- Client data layer: `searchPlaces(text)` and `getAreaSystems(bbox)` on the app provider, with `usePlaces` (debounced 250 ms, idle under 2 characters) and `useAreaSystems` (debounced 400 ms, one request per 0.01° grid cell, so panning inside a cell does not reload). Why: the picker (PR 3) needs only these.
- Without place search (no Geoapify key, a limit, an error) the app provider answers the built-in sample cities (`SAMPLE_PLACES`: Berlin, with its boundary box) and the server's reason as `notice`. Without live data it answers the sample networks whose route shapes reach the area, as local systems, with the usual live-off notice; with live data it answers only live systems. Why: the picker works with no keys (tests, e2e, a fresh checkout), and the same network is never listed twice.

## Place and Lines steps · 2026-12-30

- The steps are Place → Lines → Stops → Style → Stickers. Place replaces Network; Lines replaces Routes. Why: the owner's design; people think of where they ride, and a place is often served by several systems.
- Place: the user finds a place (Geoapify through `/api/places`; with no key, the sample Berlin and the server's reason). Picking it moves the poster's own map, not a second map: its box fills the map box (`framePlace`), or its center with a span for its kind when it has no box. It is one undo step, and the map then stops following the lines (`autoFit` off), so adding lines does not move a framed place. Why: what the user sees is what the poster prints.
- The search area is the poster's map frame: the box around the layout's map box at the current view (`viewBounds`), cut to 0.97° around its center so `/api/area` takes it after rounding. Why: one rule the user can see; a map zoomed far out still gets an answer for its middle.
- The area is searched only when a place is picked, when the user presses "Search this area" (shown over the map after a pan or zoom in the Place step), or when the Lines step opens with no area yet. Never on every pan. A new poster searches nothing until a place is picked; a poster with systems searches its current view. Why: each new area costs a Transitland call (budget); a hint says "The poster's map is the search area. Pan or zoom, then search again." the first time.
- "Transit in this area" groups systems by mode in `MODE_ORDER` (each system once per mode) and shows local and regional systems. Long-distance systems are folded under "Long distance: A, B, C, +N"; opened, they join the modes they serve, here and in the Lines tabs. Why: in a city, coaches and intercity trains crowd out the lines people ride every day.
- Rail is labelled "Rail", not "S-Bahn & rail" as in the mock. Why: the label must fit every country.
- Lines: one tab per mode of the area's systems plus the poster's own systems not in the area (their modes come from their cached route lists). A tab loads its systems' route lists only when it opens (`useRouteLists`: the existing cached `/api/routes` per system; one failed system does not hide the others). "Find a … line" filters in the browser: exact number first, then numbers that start with it, then names; natural order (U1, U2, … U10). The first 5 show; "Show all N … lines" shows the rest. Why: no call per keystroke, and lists stay short.
- Adding a line loads its shape and stops first, then adds its system (with the full credit from `getNetwork`) and the line in one undo step (`addLineSystem` + `addRoute`). Over 6 systems, the step says "A poster can mix at most 6 systems. Remove the lines of one first." before loading. Why: a system never sits on the poster without its line, and quick clicks on two systems cannot drop each other.
- Only the first system names the poster: its title becomes the place's name when the user wrote none; later systems leave the title, subtitle and name alone. Why: a Kreuzberg poster with BVG and S-Bahn lines should not be renamed after whichever system came last.
- Removing a line uses `removeRoute` (from the tray's × or the "Added" toggle). The current system stays when its last line goes, as before; the credit and the tray count only systems with lines. Why: same rule as PR 1, so the credit is right.
- The chosen place is not in the poster schema: it lives in the UI store, per poster, while the page is open. A reopened poster shows "This map area" and searches its current view. Why: the owner asked for no new schema change; the map view already says where the poster is.
- What moved from the old Routes step: the mode chips became the mode tabs; the filter became "Find a … line" (it still matches names and the Israeli feeds' cities); the "On this poster" list became the "On the poster" tray (select a badge for the line's color, Fit map to it, Edit stops and Remove in the properties panel; × removes); "Fit map" sits under the tray; the route row's badge in the line's real color, `RouteText` (now with the system name in place of the mode) and the off-line stops note on adding are kept. Dropped: the per-route stop count in the list (the properties panel shows it) and paging by 150 ("Show all" instead).
- Operator search stays as "Search by operator name instead" in the Place step (`OperatorSearch`, the old Network step without its "Current network" box). Picking a network adds it (`addNetwork`, as before) and opens Lines on the network's first mode. Why: experts can still add a system by name.


## Our own map styles · 2026-12-30

- Six "Poster maps" built in the app (`src/map/designed-styles.ts`): Poster colors (`tinted`), Land and water (`water`), Line art (`ink`), Old atlas (`atlas`), Blue lines (`blueprint`) and Noir (`noir`). Each is MapLibre style JSON on OpenFreeMap's vector tiles (`tiles.openfreemap.org/planet`, OpenMapTiles schema) and its fonts. Why: our own look for posters (flat roads, no casings, icons, shields or POIs, so no sprite), and no new host, key or cost. OpenFreeMap's credit is the same.
- Poster colors and Land and water take their colors from the palette: land is the paper, streets are the ink mixed into the paper, and the water leans to the accent (to a plain blue when the accent is the ink). Land and water draws no streets. The other four have fixed colors. Why: a map that always matches the poster, whatever palette the user picks.
- The basemap stays `kind: 'openfreemap'`; `style` now takes OpenFreeMap's styles or ours (`BASEMAP_STYLES`). No schema version change. Why: the tiles and the credit are OpenFreeMap's either way, and the change only adds values, so every saved poster still parses.
- The screen and the export load the same style through `basemapStyleSource` (a URL for OpenFreeMap's, JSON for ours, then `posterizeStyle` for tone and names). The map is built again only when `basemapStyleKey` changes: style, tone, names, and the palette for the styles that use it (and the paper for a faded tone). Why: one code path; a palette change does not reload a map that does not use the palette.
- A new palette keeps the chosen map. For our styles, the fallback color (shown while tiles load) becomes the style's land color with the new palette. Why: before, a palette always set the fallback to its plain map color, which suits only OpenFreeMap's styles.
- The Style step shows three groups: Plain, Poster maps, Street maps (OpenFreeMap's). The blue style is "Blue lines", not "Blueprint". Why: the palette called Blueprint sits in the same step.

## Looks · 2026-12-30

- The Style step opens with "Looks": 8 cards (Paper, Gallery, Night, Drafting table, Atlas, Garden, Coast, Lines only). One click sets the palette, the map and both fonts, in one undo step (`applyLook`, `src/editor/looks.ts`). Why: the owner wants the app easy for people who are not designers; one choice gives a poster whose parts fit.
- A look keeps the lines' colors and the place-name setting. Why: the lines' colors are the real ones people know (U2 red); a look must not repaint them.
- A look's fonts count as the user's (`fontsChosenByUser`), so a later layout change keeps them. Why: the look was a choice; the layout must not undo half of it.
- The card is on (`currentLook`) only while the palette, the map and the fonts all match the look. Changing any part turns it off; the other controls work as before. Why: an honest state, no hidden link between controls.
- New palette preset "Atlas" (cream paper, brown ink, rust accent) for the Atlas look.
- Look names differ from the map and palette names in the same step (Night, not Midnight or Noir). Why: the same name twice in one step is confusing, and screen readers read the names alone.

## Feed licenses for the shop · 2026-12-30

- `getNetwork` now reads each feed's `commercial_use_allowed` and `create_derived_product` and gives the network a `saleUse`: `forbidden` when a feed says "no" to either; `allowed` when every feed says "yes" to both and no feed was missed; else `unknown`. Search results have no `saleUse`. Why: Transitland's terms make each feed's license our job, and the shop sells products made with the data.
- An empty answer counts as "yes" when the feed's license is open: an SPDX id in `OPEN_LICENSES` (CC0, PDDL, CC BY 2.0–4.0, ODC-By, ODbL, OGL-UK 3.0, DL-DE BY/Zero 2.0, Etalab 2.0) or a Creative Commons BY or CC0 URL. An explicit "no" always wins. Why: many feeds fill in the license id but not the flags; live BVG has VBB's feed (CC-BY-4.0, empty commercial flag), so a strict rule would block Berlin. ODbL is in because a poster is a "Produced Work", not a derived database.
- `saleProblem` (`src/shop/license.ts`) is the one rule for the shop: every system on the poster must be `allowed`; `unknown` and missing count as not allowed. The server checks it again at order time with fresh answers. Why: safe by default; see QUESTIONS.md.
- The bundled samples (DELFI and VBB, CC BY 4.0) are `allowed`.

## Shop core with fake providers · 2026-12-30

- The order flow of `SHOP.md` runs on the server (`src/server/shop/`) with a fake payment provider and a fake print partner: nothing is charged or printed. `SHOP_ENABLED=1` turns the `/api/shop` routes on; otherwise they answer 404. Why: the flow, its rules and its tests are ready before the owner picks PayPal/Printful or others; each real provider is then one adapter behind `PaymentProvider` or `PrintPartner`.
- Routes: `GET /api/shop/products`; `POST /api/shop/orders`; `GET /api/shop/orders/<id>`; `PUT …/<id>/file`; `POST …/<id>/checkout`; `POST …/<id>/confirm`. Contract in `src/shop/order.ts` (Zod), checked on every answer. JSON bodies at most 4 KB, strict (unknown fields refused); answers are `no-store`; other sites get 403; one rate limit per client (burst 30, then one every 2 s; order creation and the file cost 5).
- Prices live only in `src/server/shop/products.ts` (placeholders: A4 $29, A2 $45, A1 $59, shipping included). Why: the browser never sends a price.
- An order id is 128 random bits (base64url). `/order/<id>` and `GET …/<id>` show only the status, product, date and tracking link: never the buyer's email or address. Why: no accounts; the link is the receipt.
- Statuses move only as `ORDER_MOVES` allows (awaiting_file → awaiting_payment → paid → submitted → shipped; failed, cancelled). Each step checks the status inside the store's update, so two requests at once cannot both pay or both print an order; a repeated confirm returns the order as it is.
- New orders pass Cloudflare Turnstile (`TURNSTILE_SECRET_KEY`; skipped without a key, which is allowed only with the fake providers) and the license rule (`saleProblem`) with each system looked up again on the server (samples from `public/samples/index.json`, live ones through `getNetwork`, cached a day). A system the server cannot look up counts as unknown.
- The print file is a PNG of exactly the product's pixel size at 300 dpi, no bleed (Printful takes no PDF), at most 150 MB; the server reads its size from the PNG header. Orders and files live in memory for now; Firestore and a Cloud Storage bucket come before launch, with the owner's OK to create them.
- Payment return links use `SITE_URL` when set; the request's origin only in development. Why: behind a proxy the Host header must not build links that a payment provider sends buyers to.

## Legal pages · 2026-12-30

- `/terms`, `/privacy` and `/credits` exist, linked from the home page's footer and from each other. Terms and Privacy are drafts: each page says "Draft … not in force" and has `noindex, nofollow` until a lawyer checks it. Why: the shop needs them before launch (Interline's terms ask for end-user terms that disclaim our data suppliers' liability), and drafts let the owner and a lawyer work on real text.
- The texts live in `src/legal/terms.ts` and `privacy.ts` as Markdown, rendered by our own small renderer (`markdown.tsx`: headings, paragraphs, lists, bold; `[PLACEHOLDERS]` highlighted). It builds React elements, never HTML strings. Why: no new package and no way for the text to inject markup.
- The Terms name each data supplier (Interline/Transitland, feed publishers, OpenStreetMap contributors, OpenFreeMap, Geoapify), give the data "as is", and say the suppliers have no liability to the user. The Privacy Policy lists what each supplier receives (OpenFreeMap sees the browser's IP address because the browser loads its tiles).
- Credits lists the map, data and place-search sources, the main software packages and the fonts, with licenses read from each package.

## Order a print · 2026-12-30

- The top bar shows "Order a print" only when `GET /api/shop/products` answers, so production (no `SHOP_ENABLED`) looks as before. The dialog offers the sizes and prices from the server, says "Test shop: nothing is charged and nothing is printed" while the providers are fake, and links the Terms.
- Ordering: the server makes the order (bot and license checks) → the browser renders the print file with the export code (PNG, the product's paper, 300 dpi, the screen's lanes, the uploaded stickers) → checks its pixel size against the order → uploads it → goes to the payment page. If the device cannot make the file at full size, it says so and suggests a smaller size. Why: the print is made from exactly what the user sees, with no second renderer on the server.
- `/order/<id>` is the receipt: it confirms the payment once when the buyer comes back with `?ref=` (or PayPal's `?token=`), then shows the status and checks again every 5 s while the order is moving. It has `noindex` and `no-referrer`. A reload confirms nothing twice.
- The Turnstile widget is not in the dialog yet (the dialog sends a placeholder token); it comes with its keys and a CSP change for `challenges.cloudflare.com`. Why: no keys yet; the fake shop takes no money.
- The e2e server runs with `SHOP_ENABLED=1`, so e2e checks a whole order with the fake providers.

## Place search on live data · 2026-12-31

- Tested with the owner's key (Kreuzberg, Brooklyn, Tel Aviv, Shoreditch, Le Marais). Three fixes:
  - A suburb or district that Geoapify names by its city (Brooklyn: `name` "New York", `suburb` "Brooklyn"; Le Marais: `name` "Paris") takes its own field as the name. Only when `name` equals `city`: some suburbs carry their parent area in `suburb`.
  - A `city` result with category `populated_place` (an OSM place point, mostly hamlets) shows as "Town", not "City".
  - A place point inside an earlier area of the same name (hyphens and case ignored: the "Tel Aviv" point inside the city "Tel-Aviv") is dropped.
- Place search ranks places near the poster map's center first: the browser sends `near=lon,lat` rounded to 0.5° (`roundNear`), the server rounds again and sends Geoapify `bias=proximity:lon,lat`; the server and browser caches key on it. Why: Le Marais in Paris did not come up among French hamlets of the same name; with the bias it is first. The grid keeps the exact view private and lets nearby views share answers. A place far from the map may need its city in the search ("Le Marais Paris").
- QUESTIONS.md "Place-search filter on live data" is answered: no `type` filter is needed.

## Unknown licenses allow sales · 2026-12-31

- `saleProblem` blocks a sale only when a system's license says "no" to commercial use or derived products (`forbidden`). `unknown`, a system not read yet, and a system the server cannot look up at order time are allowed. Why: the owner's decision ("just allow, it's public data"). This replaces the "unknown counts as not allowed" rule of "Feed licenses for the shop" above; QUESTIONS.md "Selling prints when a feed's license is unknown" is answered.

## Two print partners, one per order · 2026-12-31

- The shop sends each order to Printful or Prodigi (`src/server/shop/routing.ts`), chosen after payment when the address is known: the partner must make the product; one that prints in the buyer's region (US, CA, EU, UK, AU, JP) comes first; ties go to `PARTNER_ORDER` (Printful first: public prices); where none prints (Israel), the first that makes it. If the chosen partner refuses the order, the next one gets it; the order records the partner that took it. Why: the owner wants both, to pick the best per order by need and place, and a second partner also keeps orders going when one is down.
- With today's facts both partners print in almost the same regions, so Printful takes most orders and Prodigi is the second choice (and the only one in no region, since Printful alone prints in Japan). The choice gets more useful with products only one partner makes (Prodigi's fine-art papers) and with real prices; both are data in `PARTNER_FACTS`.
- Both are still fake (`fakePrintPartner('printful' | 'prodigi')`). Real adapters need the owner's accounts and keys. Prodigi's A-sizes and Printful's 21×30 cm (not exactly A4) are to check against their catalogues first.

## Free first phase · 2026-12-31

- `SHOP_MODE=free` turns the shop into the free phase (owner's decision): the buyer types an invite code, an email and a shipping address in the order dialog; after the print file is uploaded, `POST /api/shop/orders/<id>/redeem` checks the code and the address, moves the order to the new status `awaiting_approval`, and sends it to Printful as a **draft**. The owner approves an order by confirming the draft in Printful's dashboard. Why: no admin page or login to build and protect; Printful charges only on confirm. Free orders go to Printful only.
- Invite codes: 12 characters of Crockford base 32 (60 random bits), shown as `XXXX-XXXX-XXXX`; O, I and L read as 0, 1, 1. The owner makes them with `pnpm shop:invites <count>`; it prints the codes once and stores only their SHA-256 hashes in `SHOP_INVITES_FILE` (default `.shop/invites.json`, ignored by git, mode 600). A code is used by one order; the same order may send it again (a retry). Why: a stolen file gives no codes; 60 bits with the rate limit make guessing useless; a fast hash is enough for random codes.
- The file store is for development and one server. Firestore replaces it before launch (with the owner's OK to create the database).
- A wrong code does not lose the print file: the dialog keeps the uploaded order and sends only the code again.
- The address is checked by `addressSchema` (`src/shop/address.ts`) in the browser and on the server: a list of countries we ship to (no CU, IR, KP, SY, RU, BY); state and postal code required in the US, Canada and Australia; postal code optional elsewhere. `Address.postalCode` may now be null.
- The public order gets `free: true` for an invite order; the order page says "Free, with an invite code" and "Waiting for approval".
- Place search shows "Far away? Add the city name." under live results, because places near the map come first (owner's decision).

## Printful adapter · 2026-12-31

- `src/server/shop/printful.ts` talks to Printful's API v1 with the owner's private token (one store, "Transit Life", manual/API; scopes: orders, files, webhooks; expires 2027-12-31). One `POST /orders` per order: `confirm=false` makes a draft (free phase), `confirm=true` a paid order. `external_id` is our order id, so a retry finds the first order instead of making a second.
- Products → "Enhanced Matte Paper Poster (cm)" variants: A4 → 21×30 cm (8947), A2 → 19516, A1 → 19515. Print prices: $8.25, $12.95, $17.95 (Prodigi: $12, $16, $33). The A2 and A1 print files match ours exactly; 21×30 is 3 mm longer than A4, so Printful scales our A4 file about 1% to cover it.
- The recipient uses state codes in the US, Canada and Australia (names typed in the form are mapped, such as "New York" → NY), and the state name elsewhere.
- Tested live once with the owner's OK: one draft made, a retry found the same draft, the draft canceled (Printful keeps canceled drafts in the list). The live test is skipped unless `PRINTFUL_LIVE=1`.
- The server uses real Printful only when `PRINTFUL_API_TOKEN` is set **and** print files have a public URL (`PrintFileStore.publicUrls`). Memory files have none, so Printful stays fake until the Cloud Storage bucket exists. Why: Printful downloads the print file by URL; a draft with an unreachable file is useless.

## Print files in a Cloud Storage bucket · 2026-12-31

- Owner's choice: a private bucket (`PRINT_FILES_BUCKET`), over our own signed route (files lost on restart) and over deciding later. `cloudFileStore` (`src/server/shop/cloud-files.ts`, with `@google-cloud/storage`, the official library).
- The browser uploads straight to the bucket with a signed V4 PUT link: 30 minutes, `image/png`, and `x-goog-content-length-range: 0,<max>` in the signature, so the bucket refuses a larger file. Then it POSTs `/api/shop/orders/<id>/file`; the server reads the object's size and first 33 bytes and checks the PNG size as before. Why: Cloud Run takes at most 32 MB per request; an A1 PNG can be larger.
- Printful gets a signed V4 GET link valid 7 days (the maximum); it copies the file when it gets the order. A lifecycle rule deletes files after 30 days.
- The page's CSP `connect-src` allows `https://storage.googleapis.com` for the upload.
- The bucket does not exist yet: creating it is a cloud resource and needs the owner's OK (DEPLOY.md, "Print files bucket"). Until then files stay in memory and Printful stays fake.

## Orders and invite codes in Firestore · 2026-12-31

- `SHOP_STORE=firestore` (`src/server/shop/firestore-store.ts`, `invites.ts`; `@google-cloud/firestore` 9.4.1, official): collections `shop_orders` (one document per order) and `shop_invites` (one per code hash) in the existing `(default)` database. Why: orders in memory and codes in a file are lost on restart and not shared between instances.
- Every order change and every redeem runs in a transaction. Firestore may run a transaction again on contention, so the service's `move()` forgets the result of an earlier attempt: only the attempt that commits decides which request sends the order to the printer (a test replays the order's transaction after another request moved it; it fails without this).
- Documents read back are checked (`orderRecordSchema`, the invite schema); a damaged one is an error, not a guess.
- The stores take a small `FirestoreLike` interface (the real client fits it; tests use an in-memory fake with transaction replays). No emulator needed.
- The live security rules deny all browser access, so no rules change. Turning it on needs Firestore access for the backend's service account (owner's OK; DEPLOY.md).
- pnpm: `protobufjs` (from the Firestore client) is in `allowBuilds` as false: its postinstall only checks versions.

## Printful webhook · 2026-12-31

- `POST /api/shop/printful/webhook?secret=…` (`src/server/shop/webhook.ts`): when Printful reports a change, the server reads the order back from Printful's API (`PrintPartner.lookup`, `GET /orders/@tl-<id>`) and follows it: draft confirmed → `submitted`, `fulfilled` → `shipped` with the first https tracking link, `canceled`/`archived` → `cancelled`, `failed` → `failed`.
- Why the read-back: Printful's v1 webhooks have no signature. The URL secret (`PRINTFUL_WEBHOOK_SECRET`, ≥ 24 characters, constant-time compare) keeps strangers out; the read-back means even a forged call can only make us ask Printful. The body is never stored (it holds the address).
- Orders only move forward (`followPartner`): a late or repeated webhook changes nothing; a missed one is caught up (draft → submitted → shipped in one step).
- Anything the route cannot use answers 200, so Printful does not retry it; a wrong or missing secret, or no configured secret, answers 404.
- `pnpm shop:printful-webhook <origin> [--apply]` makes the secret and registers the URL (dry run by default). It needs the public site, so it is not run yet.

## Analytics · 2026-12-31

- Owner's choice: PostHog (EU cloud), cookieless, no IP addresses. Plan and event catalog: `docs/v2/ANALYTICS.md`.
- Events go browser → our `/api/events` → PostHog `/batch/`. Why: PostHog never sees the visitor's IP or browser, ad-blockers do not drop first-party calls, and the browser needs no PostHog library or CSP change.
- A closed catalog (`src/analytics/events.ts`), checked on both sides: 12 event names with small, typed properties; no typed text, no paths (an order page's path is its key), no ids of people.
- Visit id in memory only; Do Not Track and Global Privacy Control send nothing; off unless `POSTHOG_PROJECT_KEY` is set (then the root layout turns the browser side on, so tests and e2e send nothing).
- Poster events come from a store subscription (`editor-events.ts`), loaded only when analytics is on.
- Privacy Policy gains "Usage statistics"; a lawyer should confirm no consent is needed.

## Slow area queries fall back to the full list · 2026-12-31

- Found while testing on live data: Transitland's first `routes?operator_onestop_id=…&bbox=…` for an area can take about 44 s (later ones about 2 s); our timeout is 15 s, so the first visit to a new place failed ("Transitland took too long").
- On a timeout of the area query, the server lists all the network's routes (the behavior before the area filter) and says `areaIgnored: true`. Nobody keeps that answer (`Cache-Control: private, no-store`; the browser does not cache it), so the next visit gets the area list once Transitland has it. Other errors still fail.
- Why not a longer timeout: a buyer would wait 40 s. Why not hide the list: a long list beats an error.
