# Decisions

Agreed on 2026-12-28. Each decision names the main alternative and why we chose against it.

## Product

- **Users:** many users with accounts. Each poster has one owner. Only the owner can change or
  delete it. *Alternative:* a single editor. *Why not:* the app must serve many users.
- **Hosting:** Firebase App Hosting. *Alternative:* Vercel. *Why not:* App Hosting runs in the same
  Google project as Auth and Firestore, so the server needs no service-account secrets.

## Architecture

- **Router:** Next.js App Router, step by step. Round 1 upgrades on the Pages Router. Round 2
  moves the poster pages to server components. *Alternative:* stay on the Pages Router. *Why
  not:* new Next.js features target the App Router.
- **Data fetch:** server components and route handlers call the data layer directly. No page
  fetches its own API over HTTP. *Alternative:* a `BASE_URL` setting. *Why not:* it needs a value
  per environment and adds a network hop.
- **Database access:** server only, through the Firebase Admin SDK. Firestore rules deny all
  client access. *Alternative:* the browser uses Firestore directly, with rules. *Why not:* the
  auth logic then lives in rules, which are harder to test.
- **Auth:** the user signs in with the Firebase client SDK. The server swaps the ID token for an
  httpOnly session cookie. *Alternative:* an ID token on each request. *Why not:* server-rendered
  pages cannot see the user without extra work.
- **Client data:** TanStack Query on top of `fetch`. Reads pass an abort signal. Saves for one
  poster run in order (mutation scope). *Alternative:* axios. *Why not:* our calls are simple, and
  axios adds no value over `fetch`.
- **Validation:** Zod 4 at each API boundary and for each Firestore document. Types come from the
  schemas. *Alternative:* Valibot. *Why not:* Zod has more integrations and examples.

## Data model

- `users/{uid}`: profile data.
- `posters/{id}`: `ownerId`, `layout`, `networkId`, `routeId`, `stops{}`, `patterns{}`,
  `elements{}`, `createdAt`, `updatedAt`. The URL is `/posters/{id}`.
- The global slug (`posterType` + `routeID`) goes away. *Alternative:* a readable slug per user.
  *Why not:* it needs uniqueness checks and rename handling.
- A one-off script moves the existing posters to the owner's account.

## Map

- **Stack:** deck.gl, react-map-gl, and a mapbox-gl basemap, with the `transit-braid-deck` layer.
  Leaflet and Stadia go away. *Alternative:* Mapbox GL layers without deck.gl. *Why not:* the braid
  layer and GPU speed for many routes.
- **Risk:** WebGL prints as pixels, but Leaflet SVG did not. The first map PR is an A0 print test.
- **Tiles:** Mapbox only. The token accepts only our domains.

## Tooling

- **Package manager:** pnpm, with a 7-day minimum release age. *Alternative:* Yarn 1. *Why not:*
  Yarn 1 gets only maintenance fixes.
- **Lint and format:** Biome. *Alternative:* ESLint and Prettier. *Why not:* two tools, slower, and
  typescript-eslint limits the TypeScript version.
- **Types:** TypeScript `strict` and `noUncheckedIndexedAccess`. Version 6.0, unless Next 16 works
  with TypeScript 7.
- **Tests:** Vitest and Testing Library for units. Integration tests on the Firestore and Auth
  emulators. Playwright for e2e and the A0 print test. *Alternative:* Jest. *Why not:* Jest needs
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
2. Remove the `server` URL. Move the poster pages to the App Router.
3. Fix the poster API (double response, 405 for unknown methods).
4. Accounts with Firebase Auth.
5. Poster ownership and Firestore rules.
6. The map rewrite:
   - 6a: A0 print test.
   - 6b: Mapbox basemap.
   - 6c: braided routes.
   - 6d: stops, labels, and drag editing.
7. `.env.example`, and fail fast when a setting is missing.
8. Tests and CI.
9. Deploy on Firebase App Hosting.
