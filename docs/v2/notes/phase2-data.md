# Phase 2 · A data: notes for the orchestrator

To be merged into `DECISIONS.md` and `QUESTIONS.md` under "Phase 2 · A data".

## Decisions

- API: six GET routes with query params only: `/api/status`, `/api/networks?search=`,
  `/api/network?id=`, `/api/routes?network=`, `/api/route-geometry?route=`, `/api/stops?route=`.
  Each takes exactly its parameters (`z.strictObject`, repeated params refused). Why: the
  architecture's suggested API, plus a status probe and one network with its license credit.
- Input is checked before the key: bad input is a 400 even on a server without a key. Why:
  deterministic answers and e2e tests that never reach Transitland.
- No key → 503 `unavailable`; Transitland 401/403 → also `unavailable` (logged with "check
  TRANSITLAND_API_KEY"). Why: the client falls back to the samples on `unavailable`.
- Live route keys are Transitland's numeric ids (`^[0-9]{1,15}$`); sample route keys are
  Onestop ids. Why: the contract; `r-u33d-m8` is a bus and a tram.
- Sample network ids end in `~sample` (`o-u33d-berlinerverkehrsbetriebe~sample`). Why: the
  same operator can be listed live and as a sample; the client routes calls by id.
- A route's geometry and stops come from one upstream call, `/routes/{id}?include_geometry=true`,
  using its `route_stops`. Why: exact for that route record (no Onestop-id collisions, no
  second feed), and one call instead of two. Cost: live stops have `onestopId: null` and
  `station: null` (route_stops has neither).
- Feed choice when one operator publishes through several feeds: rank feeds by route records,
  then by colored routes, then lowest feed id; keep the best feed's record of each line; a
  record from another feed lends its color when the kept one has none. Why: one network's stop
  ids come from one feed. Live BVG (2026-12-09): DELFI and VBB tie at 261 records, VBB wins on
  colors, so U-Bahn lines have their real colors.
- Lines are deduped by mode + short name + long name (case-insensitive); the most common Onestop
  id then the lowest numeric id is kept. Why: London lists each line once per timetable plus
  short variants (27 records → 11 lines, verified live).
- Geometry: invalid points and repeats dropped, identical lines (either direction) dropped,
  longest line first, capped at the contract's 32 lines / 20,000 points. `toPosterRoute` keeps
  only the longest line. Why: braid takes one LineString per route (braid report §5); the poster
  stays small; stops are sorted along that same line.
- Stops are sorted by projecting onto the longest line (local flat projection). Why: feeds list
  them in id order.
- Search results carry a generic credit; `/api/network` reads the GTFS feeds' license records
  (cached a day) and builds the real one (feed attribution text, else "Data: <name or license
  host>, <SPDX>", plus "Via Transitland (transit.land)."). Why: reading licenses for every
  search result would cost many upstream calls. The editor must use `getNetwork`/`useNetwork`
  for `poster.network`.
- Samples are normalised at build time by `src/server/samples/convert.ts` (same functions as the
  live proxy) into `public/samples/` (`index.json` + the four files) and served as static
  files. `generate.test.ts` regenerates them only when `SAMPLES_SOURCE` is set; `samples.test.ts`
  checks them on every run. Why: no normalisation code in the browser; `data` may not import
  `server`.
- Server caches: per-kind LRU with TTL (search 1 h, network and feed licenses 24 h, route lists
  12 h, routes 24 h, "not found" 10 min), identical in-flight questions share one upstream call.
  Responses: `public, max-age ≤ 3600, s-maxage` (search 1 h, routes 6 h, route data 24 h);
  errors `no-store`. Why: the free tier has a monthly cap.
- Rate limits (in memory, per process): 60-request bursts then 1/s per client address
  (`X-Forwarded-For` first hop, else `X-Real-IP`), and the same budget for all upstream calls
  together. Why: stop a runaway client; protect the monthly quota.
- Upstream fetch: 15 s timeout, 20 MB answer cap, `redirect: 'error'` (a redirect would carry
  the apikey header elsewhere), only allow-listed endpoints and params. Logs name the endpoint
  only, never the URL, params or key.
- `import 'server-only'` in `src/server/transitland-key.ts` and `src/server/context.ts` without
  adding the `server-only` package: Next resolves it itself (verified with `next build`); tests
  stub it with `vi.mock('server-only', () => ({}))`. Why: no new dependency.
- Client: the live provider keeps finished answers in small bounded maps (on top of the HTTP
  cache); requests in flight are not shared so each caller can cancel its own.
- `toPosterStops` merges a station's platforms: same base name (without "(Berlin)", "Bhf",
  "… Station") within 250 m, at their midpoint, keyed by the first platform's id.
  `mergePosterStops` merges interchanges the same way. Labels drop a qualifier at least 60 % of
  the route's stops repeat ("(Berlin)", "Underground Station"); street names are never cut.
- Route palette: 12 colors, each with ≥ 4.5:1 contrast to white or the default ink; routes
  without a feed color take the first palette color not yet on the poster (`pickRouteColor`).
- No dependency added.

## Questions (with the assumption taken meanwhile)

- **Which feed for live BVG?** DELFI has an explicit CC BY 4.0 attribution text; VBB has the
  real U-Bahn colors but an empty `redistribution_allowed`. _Assumption:_ the ranking above
  (VBB wins the tie on colors); the network's credit names both feeds.
- **Rate limits vs. the Transitland plan.** The exact monthly cap of the owner's plan is
  unknown. _Assumption:_ 60 upstream calls a minute per server process, heavy caching. Tune
  `UPSTREAM_LIMIT` in `src/server/context.ts` if the plan allows more or less.
- **Sample network names.** Samples keep the operator's real name ("Berliner
  Verkehrsbetriebe") with `source: 'sample'`. _Assumption:_ the editor shows a "sample" badge
  when both appear in a search.
- **Recorded fixtures in the public repo** (`src/server/transitland/fixtures/`, ~750 KB) are
  Transitland answers for BVG and London (open-licensed data, no secrets). _Assumption:_ fine
  to publish; they make the normalisation tests real.

## Contract changes I would like (src/domain, orchestrator only)

- Move `distanceMeters`/`lineLengthMeters` into `src/domain/geo.ts`: `src/server/geo.ts` and
  `src/data/geometry.ts` each have a copy (a few lines) because `data` may not import `server`.
- Optional: add `getNetwork(networkId, options?)` to `NetworkProvider` (the app provider has it).
