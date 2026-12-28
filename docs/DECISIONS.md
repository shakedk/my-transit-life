# Decisions

Agreed on 2026-12-28. Each decision names the main alternative and why we chose against it.

## Product

- **Users:** many users with accounts. Each poster has one owner. Only the owner can change or
  delete it. _Alternative:_ a single editor. _Why not:_ the app must serve many users.
- **Hosting:** Firebase App Hosting. _Alternative:_ Vercel. _Why not:_ App Hosting runs in the same
  Google project as Auth and Firestore, so the server needs no service-account secrets.

## Architecture

- **Router:** Next.js App Router, step by step. Round 1 upgrades on the Pages Router. Round 2
  moves the poster pages to server components. _Alternative:_ stay on the Pages Router. _Why
  not:_ new Next.js features target the App Router.
- **Data fetch:** server components and route handlers call the data layer directly. No page
  fetches its own API over HTTP. _Alternative:_ a `BASE_URL` setting. _Why not:_ it needs a value
  per environment and adds a network hop.
- **Database access:** server only, through the Firebase Admin SDK. Firestore rules deny all
  client access. _Alternative:_ the browser uses Firestore directly, with rules. _Why not:_ the
  auth logic then lives in rules, which are harder to test.
- **Auth:** the user signs in with the Firebase client SDK. The server swaps the ID token for an
  httpOnly session cookie. _Alternative:_ an ID token on each request. _Why not:_ server-rendered
  pages cannot see the user without extra work.
- **Client data:** TanStack Query on top of `fetch`. Reads pass an abort signal. Saves for one
  poster run in order (mutation scope). _Alternative:_ axios. _Why not:_ our calls are simple, and
  axios adds no value over `fetch`.
- **Validation:** Zod 4 at each API boundary and for each Firestore document. Types come from the
  schemas. _Alternative:_ Valibot. _Why not:_ Zod has more integrations and examples.

## Data model

- `users/{uid}`: profile data.
- `posters/{id}`: `ownerId`, `layout`, `networkId`, `routeId`, `stops{}`, `patterns{}`,
  `elements{}`, `createdAt`, `updatedAt`. The URL is `/posters/{id}`.
- The global slug (`posterType` + `routeID`) goes away. _Alternative:_ a readable slug per user.
  _Why not:_ it needs uniqueness checks and rename handling.
- A one-off script moves the existing posters to the owner's account.

## Map

- **Stack:** deck.gl, react-map-gl, and a mapbox-gl basemap, with the `transit-braid-deck` layer.
  Leaflet and Stadia go away. _Alternative:_ Mapbox GL layers without deck.gl. _Why not:_ the braid
  layer and GPU speed for many routes.
- **Risk:** WebGL prints as pixels, but Leaflet SVG did not. The first map PR is an A0 print test.
- **Tiles:** Mapbox only. The token accepts only our domains.

## Tooling

- **Package manager:** pnpm, with a 7-day minimum release age. _Alternative:_ Yarn 1. _Why not:_
  Yarn 1 gets only maintenance fixes.
- **Lint and format:** Biome. _Alternative:_ ESLint and Prettier. _Why not:_ two tools, slower, and
  typescript-eslint limits the TypeScript version.
- **Types:** TypeScript 7 (native compiler; Next 16 type-checks with it). `strict` and
  `noUncheckedIndexedAccess` from round 1f. _Alternative:_ TypeScript 6. _Why not:_ 6 is the last
  JS-based line, and TypeScript 7 checks much faster.
- **Lint rules:** `useExhaustiveDependencies` and `useHookAtTopLevel` are warnings until the map
  rewrite (round 6). Only `map.tsx` and `stopLabel.tsx` break them.
- **Tests:** Vitest and Testing Library for units. Integration tests on the Firestore and Auth
  emulators. Playwright for e2e and the A0 print test. _Alternative:_ Jest. _Why not:_ Jest needs
  extra setup for ESM-only packages.
- **Guardrails:** a lefthook pre-commit hook, GitHub Actions CI, and Dependabot with a 7-day
  cooldown.

## Plan

1. Dependencies:
   - 1a: remove unused packages and switch to pnpm.
   - 1a.5: make `next build` pass (type errors, lint errors, non-page modules in `pages/`).
   - 1b: Next 16 and React 19 on Node 24.
   - 1c: major library upgrades.
   - 1d: tooling (Biome, TypeScript, Vitest).
   - 1e: TanStack Query in place of axios.
   - 1f: strict TypeScript. `map.tsx` and `stopLabel.tsx` get `// @ts-nocheck` until round 6.
2. Remove the `server` URL. Move the poster pages to the App Router. Pages read route data and
   design configs from files on the server; route IDs must match `[A-Za-z0-9_-]+`.
3. Fix the poster API (double response, 405 for unknown methods).
4. Accounts with Firebase Auth: Google sign-in; the server sets an httpOnly `__session` cookie
   (5 days). Saving, creating and deleting need a session; finding a poster stays public. Writes
   from another site get 403.
5. Poster ownership and Firestore rules:
   - 5a: `readPosterDoc` reads old and new shapes; PUT accepts only `stops`, `patterns`,
     `elements`; only the owner may change or delete (403); others see the poster read-only.
     `firestore.rules` denies all client access (already deployed that way).
   - 5b: `/posters/{id}` URLs, a "my posters" page, and a create flow.
   - 5c: a migration script that gives existing posters an owner (run only with approval).
6. The map rewrite:
   - 6a: A0 print test: deck.gl interleaved in Mapbox's WebGL context gives one 300 dpi canvas;
     two canvases give only 146 dpi for deck.gl. Details: `docs/print-test/`.
   - 6b: Mapbox basemap.
   - 6c: braided routes.
   - 6d: stops, labels, and drag editing.
7. `.env.example`, and fail fast when a setting is missing: `instrumentation.ts` checks the
   environment with Zod at start-up. The server signs in to Google with the dev key file, then
   `SERVICE_ACCOUNT_*`, then Application Default Credentials (App Hosting).
8. Tests and CI: `pnpm test` (unit), `pnpm test:int` (Firestore and Auth emulators),
   `pnpm test:e2e` (Playwright on a production build with the emulators). The emulators need
   Java 25 or later. GitHub Actions runs all of them; Dependabot waits 7 days per version.
9. Deploy on Firebase App Hosting.
