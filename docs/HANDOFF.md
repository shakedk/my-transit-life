# Handoff (2026-12-28)

> **STOP FIRST: `main` is not the app this work changed.** On 2026-12-13 PR #1 ("v2: from-scratch
> rewrite of the transit poster editor", +94,880 / −251,312 lines, 543 files) was merged into
> `main`. This session started from a stale local `main` (`a5d1696`) and never fetched, so the
> whole PR stack #7–#25 upgrades the **old** app. #7 conflicts with `main`, and merging the stack
> would undo v2. **Nothing was merged.** The owner must choose the direction before anything else
> (see "Decision needed" below).
>
> v2 on `main` today: Next 16.5, React 19.3, TypeScript 7, oxlint/oxfmt, Vitest (browser mode),
> Playwright, Zod, lefthook, deck.gl on Mapbox/MapLibre, PDF export (`@cantoo/pdf-lib`), data in
> the browser (`idb-keyval`), **no Firebase and no accounts**. Its docs: `docs/v2/` (ARCHITECTURE,
> BRIEF, DECISIONS, QUESTIONS, TECH-DEBT).
>
> **Decision needed from the owner:**
> 1. Close the stack and port the parts v2 lacks onto `main`: accounts + ownership (rounds 4–5),
>    start-up config check (7), emulator tests + CI (8), the hosting plan (9), the A0 print
>    findings (6a: one interleaved canvas = 300 dpi; two canvases = 146 dpi).
> 2. Or keep the old app as its own line (unlikely; v2 replaced it).
> The real-data steps below (token rotation, migration of 48 posters in Firestore) are done and
> stay valid whichever way: they changed the Firebase project and Mapbox account, not `main`.

State of the production plan, for the next agent. Read `docs/DECISIONS.md` first: it lists the
agreed decisions and the plan. Also read the owner's rules in `~/.claude/CLAUDE.md` (short answers,
ASD-STE100 style, ask before each commit/PR unless told otherwise).

## Working agreement with the owner

- The owner said: "keep going and accept recommended ideas until done". So: pick the recommended
  option, commit, push and open stacked PRs without asking per round.
- Still **ask first** for: merging PRs, publishing packages, writing real Firestore data,
  deploying, creating cloud resources, anything in the owner's accounts.
- Present decisions with the alternative and why ours wins (AskUserQuestion buttons).

## PR stack (all open, each based on the one before; merge in order)

| PR          | Round                                | Branch                  |
| ----------- | ------------------------------------ | ----------------------- |
| #7          | 1a pnpm, remove unused deps          | chore/1a-cleanup        |
| #8          | 1a.5 green build                     | chore/1a5-green-build   |
| #9          | 1b Next 16 + React 19                | chore/1b-next16-react19 |
| #10         | 1c library majors                    | chore/1c-library-majors |
| #11         | 1d Biome, Vitest, lefthook, TS 7     | chore/1d-tooling        |
| #12         | 1e TanStack Query                    | feat/1e-tanstack-query  |
| #13         | 1f strict TS                         | chore/1f-strict-ts      |
| #14         | 2 App Router                         | feat/2-app-router       |
| #15         | 3 route handlers + Zod               | fix/3-poster-api        |
| #16         | 4 Google sign-in, `__session` cookie | feat/4-accounts         |
| #17         | 5a ownership, poster model           | feat/5a-ownership       |
| #18         | 5b `/posters/[id]`, My posters       | feat/5b-poster-urls     |
| #19         | 5c migration script                  | feat/5c-migration       |
| #20         | 7 env check at start-up              | feat/7-config           |
| #21         | 8 emulator + e2e tests, CI           | ci/8-tests-ci           |
| #22         | 6a A0 print test                     | lab/6a-print-test       |
| #23         | 6b WebGL map behind `?map=gl`        | feat/6b-gl-map          |
| #24         | 6c braided patterns                  | feat/6c-braid           |
| #25 (draft) | 6d stops and labels, part 1          | feat/6d-stops           |

Rounds 7 and 8 were done before 6 on purpose.

## Done outside the code

- Old Mapbox token revoked. New dev token "TransitLife Dev" is restricted to
  `http://localhost:3003` and is in `.env.local`.
- The owner signed in with Google (works end to end).
- **Migration applied** (owner approved): 48 posters now owned by the owner's uid. Backup:
  `backups/posters-2026-12-28T14-13-54-142Z.json` (gitignored). A dry run now shows 0 to change.
  Skipped on purpose: 29 `PosterOct7` posters (October 7th layout, branch `origin/oct7`, never
  merged), 4 `posterGeoLogoNoa`, 1 `poster`, 3 without layout.
- Deployed Firestore rules are already deny-all (since 2022); `firestore.rules` matches.

## Round 6d: where it stopped

Branch `feat/6d-stops` (draft PR). The WebGL map (`?map=gl`) now has:

- stop dots and stop labels as DOM markers (`src/features/map/StopLayers.tsx`), a stop list in
  edit mode, saves through `useSavePoster`;
- `displayedStopIds` ported from the Leaflet map (same rules), tested;
- Leaflet parity, measured with `scripts/dev-checks/parity.mjs` on 4 posters: dots and labels
  within 2 px. Fixes that made this true: zoom snapped like Leaflet's `zoomSnap: 0.1`
  (`snapToLeafletZoom`), dot offset −(size/2 + 17) px (0 when the design has no size), label at
  point + (4, 4) px. Note: theme-ui reads numbers in `sx.top/left` as spacing-scale steps; use
  `"4px"` strings.

### Next steps for 6d

1. **Check editing in a browser** as the owner (drag a dot, drag a label, type, resize, toggle a
   stop) and that each sends one PUT with the right `stops` fields. Add e2e tests for this (seed
   a poster with `showStopLabels` / `stopIDsToDisplayFromConfig`; see `e2e/poster.spec.ts`).
2. **Ask the owner about the basemap.** Almost all designs use Stamen Toner (black and white);
   Mapbox hosts no Toner style, so `STYLE_FOR_TILE_LAYER` (`src/features/map/basemap.ts`) maps it
   to `mapbox/light-v11`, which looks pale. Options: the owner makes a Toner-like style in Mapbox
   Studio (recommended), or accept light-v11. Show before/after screenshots
   (`scripts/dev-checks/compare.mjs`).
3. Make the GL map the default; then remove Leaflet, react-leaflet, `components/map.tsx`,
   `components/stopLabel.tsx`, the Stadia URLs, and the `?map` switch. Then turn
   `useExhaustiveDependencies` / `useHookAtTopLevel` back to errors in `biome.jsonc`.
4. Decide with the owner: the pattern selector saves choices but no map ever used them (saved
   values date from a save bug; tlv25 has both patterns "hidden"). The GL map draws all patterns,
   like Leaflet.
5. Known old quirk: dragging the logo element (CustomDrag) moves it only a little and saves an odd
   position (probably native image drag). Seen on every version.

## Round 9 (not started): deploy on Firebase App Hosting (owner approved this host)

- Write `apphosting.yaml`: Node 24; env `NEXT_PUBLIC_*` (available at BUILD and RUNTIME);
  `TRANSIT_API_KEY` from Secret Manager; no service-account vars (the server uses Application
  Default Credentials, see `src/server/db.ts`).
- The owner must: create the App Hosting backend in the Firebase console (project
  `transitlife-67250`), connect the GitHub repo, make a **production Mapbox token** restricted to
  the production domain, add the production domain to Firebase Auth's authorized domains, and
  later **disconnect the Vercel integration** (it builds a preview of every PR).
- Never send `Referrer-Policy: no-referrer` or `same-origin`: Mapbox URL restrictions need the
  Referer header.

## Other open items

- `transit-braid` 0.1.3 (deck.gl 10 support) is committed on branch `deckgl-10-support` in
  `~/Dev/transit-braid` (clone of the public repo). Open its PR after 2027-01-01 12:00 UTC (the
  repo's 7-day package age rule); merge Dependabot #19 there first; then the owner tags and
  approves the npm release with 2FA. Then the app can move to deck.gl 10 (now 9.4.2).
- `/lab/print-test` uses `transit-braid-deck`; the app itself uses only `transit-braid`.
  Remove the lab page and that dependency when no longer needed.

## How to run things

- `pnpm dev` (port 3003; the dev Mapbox token only works there). Needs `.env.local` (see
  `.env.example`) and `src/lib/db/serviceAccountKey.json` (present, gitignored).
- `pnpm check` (Biome, typegen + tsc, unit tests), `pnpm build`.
- `pnpm test:int` and `pnpm test:e2e` need **Java 25+**. This Mac has none; a portable JRE was
  unpacked to `/tmp/mtl-jre` (may be gone). Get one with:
  `curl -sL "https://api.adoptium.net/v3/binary/latest/25/ga/mac/aarch64/jre/hotspot/normal/eclipse" | tar -xz -C /tmp/mtl-jre`,
  then `JAVA_HOME=$(ls -d /tmp/mtl-jre/*/Contents/Home) PATH=$JAVA_HOME/bin:$PATH pnpm test:e2e`.
- `scripts/dev-checks/*.mjs`: headless-Chrome checks against the dev server (they block or fake
  writes to `/api`, so real data is safe). `parity.mjs <posterId>` compares Leaflet and GL;
  `compare.mjs <ids…>` saves screenshots; `printtest.mjs deck 2` measures A0 print DPI (needs a
  build run with `LAB_PAGES=1`). Good test posters: `b0JhRDo0ugq6IlDxmH7X` (labels and dots),
  `nKjY45s3vsY0LAkE0mtN` (A0, two patterns), `4r0ufxXJm0WG0qorTjai` (GeoLogo).
- The pre-commit hook (lefthook) runs Biome and the type check. In zsh, pass file lists as arrays.
- pnpm refuses packages younger than 7 days (`minimumReleaseAge`).
