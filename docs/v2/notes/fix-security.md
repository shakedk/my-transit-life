# Fix S: security and data (phase 4)

Fixes for `reports/review-security.md` (all findings) and for the `review-ux.md` items rooted in
`src/server`, `src/app/api`, `src/data`, `src/security` and `next.config.ts`. Decisions are listed
first, then the deployment assumptions, questions for the owner, and changes other owners need.

## Decisions

- **Upstream calls are charged, not requests.** Every Transitland call is charged to four meters,
  and it goes out only when all four have room:
  - the client's bucket: 60 burst, then 1 per 10 s (was 30 and 1 per 30 s until 2026-12-09);
  - the client's daily share: 40 % of the daily budget (was a fifth);
  - everyone's bucket: 60 burst, then 1/s;
  - the daily budget: `TRANSITLAND_DAILY_BUDGET`, default 300.

  The client's own request limit (60 burst, 1/s, cache hits included) stays.
  - Why 300: Transitland's free Explorer plan allows 10,000 REST queries a month, and 300 × 31 is
    9,300. Tests assert that one client's burst covers a 25-page route list plus a dozen routes,
    stays within everyone's, and that no client gets half the day.

- **A spent day answers 503 `unavailable`** with a plain notice and `Retry-After` until midnight
  UTC. Cached answers cost nothing and still work; the sample networks always work.
  - Why 503 and not 429: the client did nothing wrong.
  - The client shows the server's own message. It no longer turns live data off for the session.
- **A client's own upstream limit answers 429** with `Retry-After`.
- **Route lists are cached page by page** (one hour), so a list cut short by a limit resumes at
  the page where it stopped.
- **Every server map is bounded by bytes.** Caches use LRU by JSON length; together they hold
  about 100 MB of JSON. Limiter buckets have a fixed size plus their key, 1 MB per limiter.
  - Questions running at once are capped at 256 per cache.
  - A cached answer is checked by zod and serialized once (a `WeakMap` beside the cached object),
    not again on every hit.
  - The browser's caches are bounded by bytes too.
- **Client identity.** Only headers our own proxy wrote count:
  - `TRUST_PROXY=vercel` (the default when `VERCEL=1`): `x-vercel-forwarded-for`, then
    `x-real-ip`.
  - `TRUST_PROXY=N`: the Nth X-Forwarded-For hop from the right.
  - Otherwise (`none`) everyone shares one bucket.
  - Why one bucket: Next keeps a client-sent X-Forwarded-For, and a route handler cannot see the
    socket. Sharing is safe, but it is not fair between clients.
  - IPv6 is grouped by /64; IPv4-mapped addresses become IPv4.
- **CSP with a nonce, not hashes.**
  - `src/proxy.ts` sends `script-src 'self' 'nonce-<128 bits>' 'wasm-unsafe-eval'` and replaces
    any policy header the client sent. The root layout calls `await connection()`, so pages
    render per request.
  - The trade: `/` and `/editor` are small client-side shells (no server data), so rendering them
    per request costs little. Static build files stay static and cacheable.
  - Hashes would need per-page hashes of the build's inline scripts, computed after the build
    and served by a runtime lookup: fragile. The experimental SRI only covers `<script src>`.
  - Static files get a policy with no inline scripts at all. It also governs the braid and
    MapLibre workers.
  - `'strict-dynamic'` is not used: `'self'` keeps the workers' and chunk loaders' same-origin
    scripts working without it.
  - `style-src 'unsafe-inline'` stays: React style props and the map libraries need it, and it
    cannot run script.
- **zod `jitless`** is set in `src/instrumentation-client.ts`. Zod 4's `new Function` probe was
  reported as a CSP violation on every page. Our policy never allowed eval, so parsing is
  unchanged.
- **An incomplete credit says so on the poster.** Incomplete means a license lookup failed
  (budget, 5xx, timeout), a feed has no terms on record, the operator has more than 5 feeds, or
  the text was cut to 500 characters.
  - Such a credit ends with "Check the data license before printing:
    https://www.transit.land/operators/<id>".
  - The server keeps it 5 minutes (24 h for a complete one). It is sent `private, no-store`,
    `/api/network` says `attributionComplete: false`, and the browser does not keep it.
  - With no credit required, the operator is named ("Data: MTA New York City Transit."). This
    fixes UX M10.
- **Live status.** `/api/status` is retried twice, after 0.5 s and then 1.5 s. A definite answer
  is kept for the page. A failure is answered `unreachable`, with its own notice, and is asked
  again on the next search.
  - The check runs without any caller's signal; callers wait through `abortable()`. This fixes
    UX M8 and M9.
  - Only our own `{code:'unavailable'}` body means unavailable: a platform's HTML 503 page is an
    upstream error.
- **Client calls time out after 60 s.** A body that breaks off says "The connection dropped"
  (UX Low 22).
- **Sample licensing** (`public/samples/ATTRIBUTION.md`).
  - Berlin files: offered under ODbL 1.0 (share-alike for the OSM-derived shapes). Their other
    contents stay CC BY 4.0. The repo plus `convert.ts` is how the derived database is made
    available.
  - London: OGL v3.0 plus the conditions SI 2020/749 reg. 16 sets for apps. The London credit
    now prints the OGL statement, the "cannot guarantee accuracy" line and the data date.

## Deployment assumptions

- Vercel: nothing to set. The edge overwrites `x-vercel-forwarded-for` and `x-real-ip`.
- Behind your own nginx or load balancer that appends to X-Forwarded-For: set `TRUST_PROXY` to
  the number of proxies.
- No proxy: all clients share one rate-limit bucket. In production the server logs a warning once.
- All meters are per process. With several instances (serverless), each one has its own daily
  budget, so the real cap is the number of instances × the budget.
  - For a public deployment, add the platform's WAF rate limiting (Vercel Firewall), or move the
    counters to a shared store (Vercel KV / Upstash).
  - Until then, keep `TRANSITLAND_DAILY_BUDGET` low.

## Questions for the owner

- **BODS registration.** SI 2020/749 reg. 16(2) asks anyone using BODS data in an app to register
  with DfT first (name, phone, address, email). This covers the London sample, and live UK data
  through Transitland. Do you want to register, or drop the London sample?
  - _Assumption meanwhile:_ keep it; the credit meets the other reg. 16(3) conditions.
- **The BODS terms page** refused automated fetches. The OGL claim rests on DfT's consultation
  response; please confirm it.
- **The repo has no top-level LICENSE** for the code. The sample data now states its own
  licenses.

## Changes needed in other owners' directories

- **Map / poster (`src/poster`, `src/map`):**
  - The credit line (`posterAttribution`, the frame's `attribution` box) must never be cut,
    ellipsized or hidden, at any paper size or layout. ODbL produced works must carry the OSM
    notice. An incomplete credit ends with the "Check the data license" note, so cutting the end
    loses exactly that note. Credits can be up to 500 characters: wrap, don't truncate.
  - `src/poster/dev/fixtures/sample-london-underground.json` still has the old London credit.
    Copy the new `attribution` from `public/samples/index.json`.
- **Editor (`src/editor`):**
  - When `poster.network.attribution` contains "Check the data license", the inspector could show
    it as a warning beside the credit.
  - The "unreachable" search notice says "Try again in a moment": a retry now really checks
    again.
- **Orchestrator:**
  - New or changed files outside the three feature areas: `src/proxy.ts`,
    `src/instrumentation-client.ts`, `src/app/layout.tsx` (`await connection()`) and
    `e2e/csp.spec.ts`.
  - `.env.example` could list `TRANSITLAND_DAILY_BUDGET` and `TRUST_PROXY`.

## Not done

- UX M3 (centre the map on a picked network) needs a bbox field in `NetworkSummary`, which lives
  in `src/domain`.
- UX Low 5 (interchanges matched at the dragged position) needs the original position in the
  poster schema.
- UX Low 3 (platform averaging across ±180°), Low 21 (data-side label cleanups: "Berlin, "
  prefixes, "North Harrow" → "North") and Low 22's O(n²) stop merge were not done, to land the
  security work first.
- The informational review items (absolute paths in BRIEF.md, revoking the v1 Mapbox token) are
  outside these directories.
