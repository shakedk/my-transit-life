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
- MapLibre GL 6 with deck.gl `MapboxOverlay({ interleaved: false })`. Why: deck.gl 9.4's interleaved mode breaks with MapLibre 6 (transit-braid AGENTS.md).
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

- (none yet)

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
- Fitting the map uses Web Mercator with 512 px tiles and a rough map share per layout (`MAP_SHARE` in `actions.ts`). Why: the editor may not import `src/poster/layouts.ts`; it only frames the routes once, when the first route is added, and on "Fit map".
- Home thumbnails are a small SVG of the routes, not `PosterView`. Why: one WebGL context per card would hit the browser's context limit.
- Export opens a placeholder dialog (`src/editor/ExportDialog.tsx`, `PRINT_EXPORT_READY`) that offers the poster file meanwhile; phase 3 replaces its body.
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
