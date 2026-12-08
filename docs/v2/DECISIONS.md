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

- (none yet)

## Phase 2 · B map

- (none yet)

## Phase 2 · C editor

- (none yet)
