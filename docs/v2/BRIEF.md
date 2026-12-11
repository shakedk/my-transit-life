# Transit Life v2: brief

Every agent working on v2 reads this first. The owner (Shaked) is asleep; nobody can answer
questions until morning. When something is unclear, pick the safer, simpler option, write the
assumption in `docs/v2/DECISIONS.md` (one line, with why) and keep going.

## What we are building

A modern web app for making transit-line posters (the product behind transitlife.co).

1. **Pick a network** (an operator such as BVG, MTA or TfL) from a live API (Transitland).
2. **Pick route(s)** of that network, then **stop(s)** to show on the map.
3. **Style the poster:** map background (basemap style), poster layout, colors, fonts.
4. **Arrange by hand:** drag stops and stop labels; rename labels.
5. **Stickers:** add custom icons or stickers (built-in set plus user-uploaded images), then
   move, resize and rotate them.
6. **Export:** print-ready PNG and PDF, from A4 up to A0, made in the browser.

English only. There are no accounts, no payments and no server database in v1. Posters save in the
browser (IndexedDB), and you can import and export them as JSON.

## Owner's answers (2026-12-08, final)

- The code lives on branch `v2` of `shakedk/my-transit-life`, which is a **PUBLIC** repo. It is a
  from-scratch rewrite at the repo root. We push the branch and open a **draft PR**. Never push to
  `main` or `fix-and-upgrade-using-ai`, and never force-push.
- Network data comes from **Transitland REST API v2**. The key is `TRANSITLAND_API_KEY` in
  `.env.local` and may be missing. Bundled sample networks must make the app and every test work
  with no keys.
- Mapbox token: `NEXT_PUBLIC_MAPBOX_TOKEN` in `.env.local`. It is the old public `pk.` token,
  reused for local use only. **It never goes in a committed file.**
- v1 scope: the editor plus hi-res PNG/PDF export.

## Stack (learn from transit-braid)

transit-braid (`ref/transit-braid` in the scratchpad, or github.com/shakedk/transit-braid) is
the owner's reference for tooling. Copy its conventions where they fit a Next.js app: pnpm 12,
Node >= 24, TypeScript strict, oxlint (type-aware, deny warnings), oxfmt, Vitest (unit tests, and
browser mode where it helps), Playwright e2e, lefthook, gitleaks, and GitHub Actions CI with pinned
actions. Also read its AGENTS.md, CONTRIBUTING.md and DEVELOPMENT.md for style rules.

- Next.js (App Router, latest stable), React (latest stable), TypeScript strict.
- Maps: **deck.gl 9** with **Mapbox GL JS v3** basemaps (via `@deck.gl/mapbox` or
  react-map-gl, whichever works best), and a keyless "plain" background (solid color, no tiles)
  that is used in tests and when no token exists.
- **transit-braid + transit-braid-deck** (`BraidLayer`) draw routes side by side where they share
  streets. It is a hard requirement and the centerpiece of the map.
- State: a single typed poster document, with a zod schema and versioning.

## Dependency policy (security)

- Use only packages published **at least 5 days ago**. Enforce it in pnpm with
  `minimumReleaseAge: 7200` (minutes). Exceptions: `transit-braid`, `transit-braid-deck` and
  the `@deck.gl/*` / `deck.gl` packages.
- Pin exact versions. Prefer well-known, maintained packages, and as few as possible. No
  abandoned packages, no typosquats. Check the npm page, the repo and the weekly downloads.
- Do not run dependency build scripts unless they are allow-listed (pnpm `onlyBuiltDependencies`).
- `pnpm audit` must be clean (or every remaining finding written up in DECISIONS.md).

## Security rules

- Secrets live only in `.env.local`, which is gitignored. The Transitland key is **server-only**:
  it is used in Next route handlers, never shipped to the client, never `NEXT_PUBLIC_`, and never
  logged.
- The API proxy validates every input with zod and allow-lists query params and ids (Onestop id
  format). It times out, caches responses, rate-limits requests and returns safe error messages.
- Uploaded stickers: accept PNG, JPEG and WebP only, check the magic bytes, cap the size, and decode
  them to bitmaps. **Never inline user SVG** (or sanitize it by rasterizing). No
  `dangerouslySetInnerHTML`.
- Imported poster JSON goes through the zod schema, which caps sizes, before it touches state.
- Set security headers (CSP that allows only Mapbox and our own API, frame-ancestors none,
  nosniff, referrer-policy).
- gitleaks runs in lefthook and CI. Before every commit, check that no `pk.` or `sk.` token
  and no key is in a tracked file.

## Fonts and assets

The old app ships commercial fonts (Johnston ITC, FF Transit, Avrile Sans) in a public repo.
**Do not carry them over.** Use only OFL or other open fonts. Good poster fonts include Inter,
Space Grotesk, Archivo, Barlow (Condensed), Oswald, Bebas Neue, IBM Plex Sans, DM Sans, Overpass
and Work Sans. Do not copy old agency logos either: they are trademarks. Built-in stickers must be
original (simple SVGs we draw, shipped as static files) or come from an openly licensed icon set.

## Quality bar

- `pnpm check` (format check, lint, typecheck, unit tests, build, e2e) passes from a clean clone.
- Tests run on bundled sample data and the plain background. They never need network access or
  keys.
- Code is small and readable, with plain-language comments where they help. Keep modules small,
  with clear boundaries (see `docs/v2/ARCHITECTURE.md` once it exists).
- Accessible UI: labels, keyboard focus and sufficient contrast.

## Where things are (scratchpad = `/private/tmp/claude-501/-Users-shakedofek-orca-workspaces-my-transit-life-lungfish/c8539d13-53ba-404e-9674-7b11f2ca8f73/scratchpad`)

- `ref/transit-braid`: a shallow clone of transit-braid. Read only, never run its scripts.
- `ref/ai-branch`: a checkout of `origin/fix-and-upgrade-using-ai`, the older attempt, for ideas
  only.
- `reports/`: research reports from agents.
- The old v1 app is on `main` (Next 12, Leaflet). Its sample data is in `public/data/*.json` and its
  design configs are in `public/designConfig/`.

## Transitland: what we verified (2026-12-08, with the owner's key)

- Auth is the `apikey` request header. With no key you get HTTP 401. The key works.
- `GET /api/v2/rest/operators?search=bvg` returns `o-u33d-berlinerverkehrsbetriebe` (BVG).
- `GET /api/v2/rest/routes?operator_onestop_id=…&include_geometry=true` returns routes with a
  `MultiLineString` geometry. **`route_short_name=` and `search=` do NOT filter routes the way you
  would expect** (`route_short_name=100` returned 61, 60 and 623; `search=100` returned ferries
  F10 to F23). So page through all of an operator's routes (the `meta.after` cursor) and filter
  on our side. Cache hard: the free tier has a monthly request cap.
- `route_type` uses extended GTFS codes (700 = bus, 1000 = ferry), not only 0 to 12. Map both.
- `GET /api/v2/rest/stops?served_by_onestop_ids=<route id>` returns the route's stops
  (58 for BVG route 61).
- **UK Bus Open Data (BODS) is hidden** until the owner registers with the DfT (2026-12-11):
  BODS-only operators and BODS routes never reach search, routes or stops unless
  `TRANSITLAND_ALLOW_BODS=1`. Transitland's BODS feed is `f-bus~dft~gov~uk`
  (`src/server/transitland/bods.ts`).

## How we work tonight (orchestration)

- The orchestrator (main session) runs phases; agents do the work. Phase 1 is the foundation:
  scaffold, tooling, poster schema and `docs/v2/ARCHITECTURE.md`. Phase 2 is parallel feature
  work (data, map, editor) in separate git worktrees, each owning its own directories. Phase 3 is
  integration, drag interactions and export. Phase 4 is review, fixes and the draft PR.
- Commit small, working steps with clear messages. End every commit message with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push: the orchestrator pushes.
- Never print, log or commit `TRANSITLAND_API_KEY` or the Mapbox token. Never edit `.env.local`.
  When you need the key, read it from
  `/Users/shakedofek/orca/workspaces/my-transit-life/lungfish/.env.local`.
- Decisions go in `docs/v2/DECISIONS.md` (one line each, with why). Questions for the owner go in
  `docs/v2/QUESTIONS.md`, each with the assumption you took meanwhile.
- When you finish, write a detailed report to the scratchpad `reports/` dir and reply with a short
  summary (at most 200 words): what is done, what is not, and anything that blocks others.

## Research results (read the reports before phase 2/3 work)

Reports are in the scratchpad `reports/`: `export-research.md`, `braid-integration.md` and
`samples.md`. Sample networks (licensed for redistribution, with `ATTRIBUTION.md`) are in
`ref/samples/`.

- **The old Mapbox token is revoked** (HTTP 401, verified 2026-12-08). Basemaps therefore come
  from a provider abstraction with three kinds: `plain` (deck.gl only, no tiles, used in tests),
  `openfreemap` (MapLibre GL + OpenFreeMap styles, keyless, OSM attribution, the default street
  background), and `mapbox` (Mapbox GL v3, offered only when `NEXT_PUBLIC_MAPBOX_TOKEN` is set
  and valid). Mapbox posters show the Mapbox logo and "© Mapbox © OpenStreetMap".
- **Braid in Next:** load the map with `dynamic(..., { ssr: false })`. The CSP `script-src` needs
  `'wasm-unsafe-eval'`, and map libraries need `worker-src blob:`. Feed braid one LineString per
  route (the longest part), not every part. Key routes by Transitland's numeric `id`, because
  `onestop_id` is not unique. Width and spacing are in pixels and depend on zoom. Stop dots must
  snap to the shifted lanes: subclass BraidLayer and read `state.result`. See the report.
- **Stops** come in internal-id order: order them by projecting onto the route line. Colors are
  often null, so assign a palette.
- **Export:** tiled offscreen rendering, frame painted on canvas, streamed PNG/PDF
  (`@cantoo/pdf-lib`). A0 defaults to 150 to 200 DPI. See the report.
