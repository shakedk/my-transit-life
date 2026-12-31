# Transit Life v2: architecture

Read [BRIEF.md](BRIEF.md) first (product, rules, security). This page says where code lives, what
may import what, how data flows, and who owns which files in phase 2.

## 1. Stack and commands

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript 7 strict · zod 4 · deck.gl 9.4 ·
transit-braid + transit-braid-deck 0.1.2 · MapLibre GL 6 (OpenFreeMap) · zustand 5 ·
idb-keyval 6 · @fontsource open fonts · @cantoo/pdf-lib (export, phase 3).
Tooling as in transit-braid: pnpm 12, oxlint (type-aware, warnings denied), oxfmt, Vitest
(Node + Chromium browser mode), Playwright, lefthook, gitleaks, zizmor, GitHub Actions.

| Command                                        | What it does                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `pnpm install`                                 | Dependencies and the git hooks (lefthook)                                        |
| `pnpm exec playwright install chromium`        | The test browser (once)                                                          |
| `pnpm dev`                                     | Dev server on http://localhost:3000                                              |
| `pnpm check`                                   | Everything CI checks: workflow lint, format, lint, types, unit tests, build, e2e |
| `pnpm test`                                    | Unit tests once (Node `*.test.ts`, Chromium `*.browser.test.ts(x)`)              |
| `pnpm exec vitest`                             | Unit tests in watch mode                                                         |
| `pnpm e2e`                                     | Playwright against the production build on port 3100 (`pnpm build` first)        |
| `pnpm format` / `pnpm lint` / `pnpm typecheck` | One check at a time                                                              |
| `pnpm secrets`                                 | gitleaks over the whole history                                                  |
| `pnpm setup:tools`                             | Pinned gitleaks and zizmor (SHA-256 checked) into `~/.local/bin`                 |

## 2. Directory layout

Owner in brackets: **[P1]** = phase 1 / orchestrator only, **[A]** data, **[B]** map and render,
**[C]** editor UI. In phase 2 an agent edits only its own paths (section 6).

```
src/
  domain/            [P1] THE CONTRACT. Pure TS + zod, no React, no browser or server APIs.
    poster.ts          Poster document schema v1, parsePoster(), parsePosterFile(), createPoster()
    network.ts         NetworkSummary/RouteSummary/RouteGeometry/StopSummary, NetworkProvider,
                       NetworkError, API response schemas, routeModeFromGtfs()
    ids.ts             network ids (Onestop), route/stop keys, local ids
    geo.ts             LonLat, MultiLineString, hex colors
    paper.ts           A4..A0, poster units, zoomAtWidth()
    fonts.ts           the open font list (ids, CSS families)
    stickers.ts        built-in sticker URL rule, upload types, sniffImageType()
  security/          [P1] headers.ts: CSP and security headers (used by next.config.ts)
  fonts/             [P1] load-fonts.ts: @fontsource CSS, imported by the root layout
  app/
    layout.tsx, globals.css   [P1]
    page.tsx, page.module.css [C] home page
    editor/                   [C] /editor route (thin: renders src/editor/Editor)
    api/                      [A] route handlers: the Transitland and Geoapify proxies
  server/            [A] server-only code: Transitland and Geoapify clients, caches, rate limits,
                         key access
  data/              [A] client data: providers (sample + live), hooks, to-poster conversion
  map/               [B] deck.gl + basemaps (plain / OpenFreeMap), BraidLayer, stops, labels
  poster/            [B] PosterView, layouts (pure geometry), title/attribution, sticker drawing
  editor/            [C] app shell, pickers, style + stickers panels, store, undo/redo,
                         IndexedDB persistence, JSON import/export
  export/            [phase 3] PNG/PDF export (see the scratchpad export-research report)
public/
  samples/           [A] bundled sample networks (licensed; ATTRIBUTION.md beside them)
  stickers/          [C] built-in stickers: our own simple SVGs, <id>.svg
e2e/
  fixtures.ts, smoke.spec.ts  [P1] shared fixture (blocks external hosts, fails on page errors)
  data.spec.ts [A] · map.spec.ts [B] · editor.spec.ts [C]
docs/v2/             [P1] BRIEF, ARCHITECTURE; DECISIONS and QUESTIONS have one section per agent
```

Root config (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `next.config.ts`,
`tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`, `.oxlintrc.json`, `.oxfmtrc.json`,
`lefthook.yml`, `.github/`, `scripts/`) is **[P1]**.

## 3. Module boundaries

Imports go one way. A cycle or an arrow against this table is a bug.

| Module              | May import                                                                  | Must not                                               |
| ------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ |
| `domain`            | `zod` only                                                                  | anything else in `src/`, React, `window`, `process`    |
| `server` [A]        | `domain`, Node/Web APIs                                                     | React, `data`, `map`, `poster`, `editor`               |
| `app/api` [A]       | `domain`, `server`                                                          | client code                                            |
| `data` [A]          | `domain`, React (hooks)                                                     | `server` (it holds the key), `map`, `poster`, `editor` |
| `map`, `poster` [B] | `domain`, deck.gl, transit-braid(-deck), maplibre-gl                        | `data`, `editor`, `server`                             |
| `editor` [C]        | `domain`, `data` (public entry points), `poster/PosterView`, `map/basemaps` | `server`, deck.gl/map libraries directly               |
| `app` pages [C]     | `editor`, `domain`                                                          | `server`                                               |

Rules that follow from it:

- **The renderer draws a `Poster` and nothing else.** `PosterView` takes the document as a prop
  and reads no store, no provider, no network data. Preview and export draw the same thing.
- **The editor changes the `Poster` only through its store**, as pure edits
  (`update(poster => newPoster)`), so undo/redo is a stack of documents.
- **Everything from outside is parsed first:** IndexedDB records and imported files go through
  `parsePoster()` / `parsePosterFile()`; API responses through the `network.ts` schemas; route
  handler inputs through zod. Never cast `JSON.parse` output to a type.
- **Server-only stays server-only:** `TRANSITLAND_API_KEY` and `GEOAPIFY_API_KEY` are read in
  `src/server` and used only by `src/app/api` route handlers. It is never `NEXT_PUBLIC_`, never logged, never in a response.
- Browser-only libraries (deck.gl, MapLibre, transit-braid's worker) load in client
  components, behind `next/dynamic(..., { ssr: false })`, created in `useEffect` and cleaned up
  (`deck.finalize()`, `map.remove()`) on unmount.
- Styling: CSS Modules (`*.module.css`) beside the component; global tokens in
  `src/app/globals.css`. No CSS framework. No `dangerouslySetInnerHTML` (lint error).

## 4. Data flow

```
 Transitland REST v2 ──(apikey header, server only)──► src/server  (fetch, timeout, cache, rate limit)
                                                          │
                                       src/app/api/*  (zod-validated query params → our JSON shapes)
                                                          │  same origin, CSP connect-src 'self'
 public/samples/*.json ──► sample provider ──┐            ▼
                                             ├──► src/data/provider.ts  getNetworkProvider(): NetworkProvider
                                             │        (live + sample merged, in-memory cache)
                                             │            │
                                             │    src/data/hooks.ts (useNetworks / useRoutes / useStops)
                                             │    src/data/to-poster.ts (RouteSummary+geometry → PosterRoute, stops → PosterStop[])
                                             │            │
                                             │            ▼
 IndexedDB (idb-keyval) ◄── parsePoster ──► src/editor/store.ts  { poster, update, undo, redo }
 JSON file import/export ◄─ parsePosterFile ┘            │  poster (prop)
                                                          ▼
                                     src/poster/PosterView.tsx (layout boxes in poster units)
                                                          │
                                     src/map: basemap (plain Deck | MapLibre+OpenFreeMap)
                                              + deck layers: BraidLayer (routes side by side),
                                                stop dots snapped to the lanes, labels, stickers
                                                          │
                                     phase 3: src/export renders the same Poster in tiles → PNG/PDF
```

Picking a route (C) runs: `provider.getRouteGeometry(id)` and `provider.listStops(id)` →
`toPosterRoute()` / `toPosterStops()` (A) → `update()` in the store (C) → `PosterView` redraws (B).

### Editor steps

The editor has five steps: **Place → Lines → Stops → Style → Stickers** (`src/editor/ui-store.ts`
`STEPS`; the rail and panel are in `src/editor/Editor.tsx`).

- **Place** (`steps/PlaceStep.tsx`): "Find a place" (`steps/PlaceSearch.tsx`, an ARIA combobox on
  `usePlaces`, with Geoapify's credit) moves the poster's own map to the place (`framePlace`).
  The map's frame is the search area (`src/editor/area.ts`: `viewBounds` of the layout's map box,
  cut to 1° for `/api/area`). "Transit in this area" lists `useAreaSystems` by mode
  (`src/editor/lines.ts`); long-distance systems are folded. The area is searched only when a
  place is picked or the user presses "Search this area" over the map (`canvas/PosterCanvas.tsx`).
  "Search by operator name instead" shows `steps/OperatorSearch.tsx` (the old network search).
- **Lines** (`steps/LinesStep.tsx`): one tab per mode of the area's systems and the poster's
  own systems. A tab loads its systems' route lists (`useRouteLists`, cached per system) and
  filters them in the browser. Adding a line loads it (`loadPosterRoute`), then adds its system
  if needed (`addLineSystem`, at most 6) and the line in one undo step. "On the poster" lists every
  line; a badge selects the line (color and details in the properties panel), × removes it.
- The search area and the mode tab live in the UI store, per poster, for the page's life
  (`src/editor/data/area-data.ts`). The poster schema does not store the place.

## 5. The contract in short (`src/domain`)

- **Poster** (`poster.ts`): `schemaVersion: 4`, id/name/dates, `networks` (up to 6, each with
  source, Onestop id, name, attribution; unique by id; the last one is the editor's current
  network), `routes` (key, `networkId` of one of the poster's networks, Onestop id, names, mode,
  color, MultiLineString geometry),
  `stops` (key, name, position, routeIds, dot style or null, label text/visible/offset/anchor),
  `basemap` (`plain` color | `openfreemap` style with a `fallbackColor`), `layout` (id, paper A4..A0, orientation), `palette`, `fonts` (title, body),
  `text` (title, subtitle), `style` (line width, gap, default dot, label size), `stickers`
  (builtin id or upload asset ref, x/y/size/rotation) and `view` (center, zoom, bearing).
  Caps: 30 routes, 6 networks, 1,000 stops, 100 stickers, 1,000,000 points, string lengths
  (`POSTER_LIMITS`). The data credit names only the networks with routes on the poster (all of
  them while it has no routes): `networkCredit` in `src/poster/content.ts`.
- **Units** (`paper.ts`): offsets, sizes and widths are poster units; the poster is always
  1,000 units wide. `view.zoom` is the map zoom at 1,000 CSS px wide; draw at width `w` with
  `zoomAtWidth(zoom, w)` and scale widths by `w / 1000`. Then transit-braid's lanes (pixels ×
  metres per pixel) stay the same at every size. Export keeps the preview's zoom and raises the
  pixel ratio (braid report).
- **Ids** (`ids.ts`): networks use Onestop ids (`o-…`). Routes and stops use a provider-chosen
  **key**, because route Onestop ids are not unique (BVG `r-u33d-m8` is a bus and a tram). Live
  data: Transitland's numeric id; samples: the Onestop id. Keys are opaque; Onestop ids are
  carried separately for display. Ids allow letters of any script (`…schönhauser…`).
- **Changing the contract:** only the orchestrator edits `src/domain`. If you need a change, keep
  working against the current one, and write the exact change you need in your report (and in
  your DECISIONS section). Adding an optional field with a default never breaks old files;
  anything else bumps `POSTER_SCHEMA_VERSION` and adds a `migrate()` step.

## 6. Phase 2 ownership (three agents, three worktrees)

Each agent works in its own git worktree on its own branch from `v2`, edits **only** the paths
below, and keeps the exported names and signatures of its placeholders (it may add optional
props/params). Placeholders compile today, so every branch builds from the start.

| Agent        | Owns (edits only these)                                                                             | Entry point to fill in                             | e2e spec             |
| ------------ | --------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------- |
| **A** data   | `src/server/`, `src/app/api/`, `src/data/`, `public/samples/`                                       | `src/data/provider.ts`, `hooks.ts`, `to-poster.ts` | `e2e/data.spec.ts`   |
| **B** map    | `src/map/`, `src/poster/`                                                                           | `src/poster/PosterView.tsx`, `src/map/basemaps.ts` | `e2e/map.spec.ts`    |
| **C** editor | `src/editor/`, `src/app/page.tsx`, `src/app/page.module.css`, `src/app/editor/`, `public/stickers/` | `src/editor/Editor.tsx`, `src/editor/store.ts`     | `e2e/editor.spec.ts` |
| orchestrator | everything else (section 2: **[P1]**)                                                               | -                                                  | `e2e/smoke.spec.ts`  |

### Agent A: data

- **Owns:** `src/server/**`, `src/app/api/**`, `src/data/**`, `public/samples/**`,
  `e2e/data.spec.ts`.
- **Entry points (placeholders now):**
  - `src/data/provider.ts`: `getNetworkProvider(): NetworkProvider`
  - `src/data/hooks.ts`: `useNetworks(search)`, `useRoutes(networkId)`, `useStops(routeId)`,
    each returning `AsyncState<T>`
  - `src/data/to-poster.ts`: `toPosterRoute(route, geometry, color)`,
    `toPosterStops(stops, routeId)`
  - `src/server/transitland-key.ts`: `transitlandKey()`; `src/app/api/networks/route.ts`
- **Builds:**
  - The Transitland proxy: route handlers that zod-validate and allow-list params and ids, call
    Transitland with the `apikey` header and a timeout, page through `meta.after`, dedupe (the
    same route in several feeds or timetables), map `route_type` (basic and extended), cache
    hard (free-tier cap), rate-limit per client, and answer `apiErrorSchema` bodies with safe
    messages. UK Bus Open Data (BODS) feeds stay hidden (left out of search; a 404 notice for a
    BODS network or route) unless `TRANSITLAND_ALLOW_BODS=1` (`src/server/transitland/bods.ts`).
  - A live provider (fetches our `/api`), a sample provider (the four networks in the scratchpad
    `ref/samples/`, BVG merged into one network, with attribution), and the merged
    `getNetworkProvider()`.
  - Stops sorted along the route; palette colors when the feed has none; a station's platform
    pairs merged in `toPosterStops`.
- **Suggested API** (A owns both sides and may rename; use query params, not path segments):
  `GET /api/networks?search=` → `networkListSchema` · `GET /api/routes?network=` →
  `routeListSchema` · `GET /api/route-geometry?route=` → `routeGeometrySchema` ·
  `GET /api/stops?route=` → `stopListSchema` · `GET /api/area?bbox=` → `areaSystemListSchema` ·
  `GET /api/places?text=` → `placeListSchema` (Geoapify; `src/domain/area.ts`).
- **Tests:** Node tests for parsing, dedupe, sorting, and the proxy's validation, timeout, cache
  and rate limit, against recorded fixtures (the scratchpad `ref/samples/raw/`), never the live
  API. Without `TRANSITLAND_API_KEY` the live provider reports `unavailable` and the samples
  still work.

### Agent B: map and render

- **Owns:** `src/map/**`, `src/poster/**`, `e2e/map.spec.ts`.
- **Entry points (placeholders now):**
  - `src/poster/PosterView.tsx`: `PosterView(props: PosterViewProps)`, `PosterSelection`
  - `src/map/basemaps.ts`: `basemapChoices()`, `BasemapChoice`
- **Builds** (read the scratchpad `reports/braid-integration.md` first):
  - `PosterView`: paper and layout (`classic`, `full-bleed`, `framed`) from a pure
    `src/poster/layouts.ts` that returns boxes in poster units, so phase 3's export paints from
    the same boxes.
  - The map, client-only. Plain background: a standalone deck.gl `Deck`. OpenFreeMap: MapLibre GL
    with `MapboxOverlay({ interleaved: false })` (deck 9.4's interleaved mode breaks with
    MapLibre 6).
  - One `BraidLayer` per poster: one LineString per route (the longest part), a stable layer id,
    memoized `data` and `stations`, `getColor` from the poster.
  - Stop dots snapped to the lanes (subclass `BraidLayer`, read `state.result`) with the poster's
    dot styles; labels with offsets; stickers (built-in via `builtinStickerUrl`, uploads via a
    bitmap the editor passes in a prop B adds).
  - Attribution: OpenStreetMap/OpenFreeMap and the networks' credit (`networkCredit`).
- **Tests:** Node tests for layouts and the routes-to-braid step; Chromium browser tests
  (`*.browser.test.tsx`) that render `PosterView` with `PLAIN_BASEMAP`; `e2e/map.spec.ts` on the
  plain background (the fixture blocks tile hosts).

### Agent C: editor UI

- **Owns:** `src/editor/**`, `src/app/page.tsx`, `src/app/page.module.css`,
  `src/app/editor/**`, `public/stickers/**`, `e2e/editor.spec.ts`.
- **Entry points (placeholders now):**
  - `src/editor/Editor.tsx`: `Editor()`
  - `src/editor/store.ts`: `useEditorStore` with `EditorState` (`poster`, `update`, `undo`,
    `redo`, `canUndo`, `canRedo`)
- **Builds:**
  - The app shell: accessible labels, keyboard focus, contrast.
  - Place, line and stop pickers on A's hooks and provider (see "Editor steps" in section 4). Their placeholders return nothing
    until A merges: build against the types, and test with posters you build in the test.
  - Style panel: basemap (`basemapChoices`), layout, paper, orientation, palette, fonts
    (`FONTS`), title and subtitle, line and dot styles.
  - Stickers panel: built-in SVGs we draw; uploads PNG/JPEG/WebP only, `sniffImageType` on the
    bytes, `MAX_UPLOAD_BYTES`, decoded to a bitmap within `MAX_UPLOAD_DIMENSION`, bytes stored
    in IndexedDB by asset id.
  - Store with bounded undo/redo (rapid edits coalesced), autosave to IndexedDB (idb-keyval) and
    a "my posters" list.
  - JSON export/import as `posterFileSchema` (`format: 'transit-life-poster'`, assets as
    base64), checked with a file size cap and `parsePosterFile` before anything touches state.
- **Tests:** Node tests for the store (undo/redo, coalescing, caps) and import/export (bad files
  first); Chromium browser tests for components and IndexedDB; `e2e/editor.spec.ts` on sample
  data and the plain background.

### Shared files during phase 2

- **Do not edit** `src/domain/**`, root config, `package.json`, `pnpm-lock.yaml`,
  `src/app/layout.tsx`, `src/app/globals.css`, `src/fonts/**`, `src/security/**`,
  `e2e/fixtures.ts`, `e2e/smoke.spec.ts`, `docs/v2/BRIEF.md`, `docs/v2/ARCHITECTURE.md`.
- **Dependencies:** everything planned is installed. If you truly need another package, vet it
  (5-day rule, maintained, popular), add it in a commit that touches only `package.json` and
  `pnpm-lock.yaml` (`chore(deps): …`), and say why in your report, so the orchestrator can redo
  it cleanly at merge time.
- **DECISIONS.md / QUESTIONS.md:** append only, under your own section heading (`Phase 2 · A
  data`, `· B map`, `· C editor`), so merges don't conflict.
- `e2e/smoke.spec.ts` relies on a level-1 heading on `/` (containing "Transit Life") and on
  `/editor`, a link to `/editor` on the home page, and `data-testid="poster-view"` on
  `PosterView`'s root. Keep those.
- If `pnpm check` fails because of another owner's file, don't fix it there: note it in your
  report.

## 7. Testing rules

- No test needs the network or a key. Unit tests use fixtures; posters in tests use
  `createPoster({ basemap: PLAIN_BASEMAP })`. Every e2e spec imports `test`/`expect` from
  `e2e/fixtures.ts`, which aborts requests to any host but the app and fails on page errors.
- Tests run the real code (no mocks of our own modules) and try bad input first: null, empty,
  malformed, too big. Name files `*.test.ts` (Node) or `*.browser.test.ts(x)` (Chromium; use
  `vitest-browser-react`'s `render`).
- WebGL in CI is software (SwiftShader, enabled in both configs). Keep canvases small in tests.

## 8. Security checklist per change

From BRIEF.md and transit-braid's DEVELOPMENT.md §6: inputs validated with zod at every boundary;
no `eval`/`new Function`/`dangerouslySetInnerHTML`; untrusted text never reaches HTML except as
React text; ids only as encoded query values; uploads sniffed, capped and decoded, never SVG;
secrets only in `.env.local`, never logged; `pnpm audit` clean; no new install scripts
(`allowBuilds` in `pnpm-workspace.yaml`); CSP changes only in `src/security/headers.ts` [P1].
