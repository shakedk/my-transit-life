# Deploy: Firebase App Hosting

Production runs on Firebase App Hosting, project `transitlife-67250`. App Hosting builds the
repo from GitHub with Cloud Build and runs it on Cloud Run. `apphosting.yaml` holds the run
settings and the environment. Values set in the Firebase console win over that file.

## Set-up (done 2026-12-29)

**Offline since 2026-12-29.** The backend was deleted to make more changes before launch. The
secret, the GitHub app and the Blaze plan stay. To go live again, do steps 2 and 3 below (the
secret exists, so skip step 1).

The backend had: ID `transit-life`, region `europe-west4` (the closest App Hosting region to
Israel; there is no `me-west1`), runtime `nodejs24`, repo `shakedk/my-transit-life`, root `/`,
live branch `main`, automatic rollouts on. URL:
`https://transit-life--transitlife-67250.europe-west4.hosted.app`. The project is on the Blaze
plan; with `minInstances: 0` there is no cost while nobody uses the app.

To set it up again (Firebase CLI signed in as the project owner, `npx -y firebase-tools@latest`):

1. Store the Transitland key: `firebase apphosting:secrets:set transitland-api-key` → choose
   Production; answer No to adding it to `apphosting.yaml` (it is already there).
2. Create the backend: `firebase apphosting:backends:create` (region, name, root `/`, GitHub
   repo, runtime `nodejs24`). Answer No to "deploy now". The console wizard hung on the GitHub
   step; the CLI works. Sign in to the Google account that owns the project, install the Firebase
   App Hosting GitHub app on this repo only, and select the repo (not "Missing a repo?").
3. Let the backend read the secret, then roll out:

   ```sh
   firebase apphosting:secrets:grantaccess transitland-api-key --backend transit-life --location europe-west4
   firebase apphosting:rollouts:create transit-life --git-branch main
   ```

No Mapbox token: production has no Mapbox backgrounds (DECISIONS, "Mapbox dropped").

## Check after a rollout

First rollout (2026-12-29): all passed. `/`, `/editor`, `/api/status` and a live network search
answer 200; the page has a nonce CSP and no CSP errors; the street map loads from OpenFreeMap and
no Mapbox request or option appears. The only console error is a 404 for `/favicon.ico` (the app
has no icon yet).

What to check

- `/`, `/editor` and `/api/status` answer 200. The logs have no "invalid values" message from
  the start-up check (`src/server/env.ts`).
- The browser console shows no Content-Security-Policy errors. The nonce comes from
  `src/proxy.ts`, and Firebase says Next's proxy is not yet the same on every host.
- The build log shows pnpm 12 (from `packageManager`) and `pnpm install --frozen-lockfile`.
- The OpenFreeMap backgrounds draw on the hosted URL, and no Mapbox background is offered.

## Open

- **Client addresses for rate limits.** `TRUST_PROXY=none` means the server cannot tell clients
  apart, so the per-client limits are off; only everyone's limit and the daily budget apply. App
  Hosting puts a CDN and Google load balancers in front of Cloud Run. Google does not document
  how many there are, so no `X-Forwarded-For` hop count is safe. A third party reports an
  `x-fah-client-ip` header set by App Hosting, but Google does not document it. Decide after a test on the live backend: for a short time, log the
  `X-Forwarded-For` and `x-fah-client-ip` headers that reach the app. Send requests with fake
  values in both headers, from two networks (for example, Wi-Fi and a phone). Trust a header only
  if Google writes over the fake value.
- **One instance.** `maxInstances: 1` keeps the rate limits and the daily Transitland budget
  correct (they are in memory). Raise it only with the shared store (TECH-DEBT).

## To do before place search goes live

Place search (`/api/places`) needs a Geoapify key. Without it the route answers 503 and the rest
of the app works. `apphosting.yaml` does not list the key yet: a secret it names must exist, or
the rollout fails. When there is a key:

1. Store it: `firebase apphosting:secrets:set geoapify-api-key` → choose Production; answer No
   to adding it to `apphosting.yaml`.
2. Add it to `apphosting.yaml` under `env`, runtime only, like the Transitland key:

   ```yaml
   - variable: GEOAPIFY_API_KEY
     secret: geoapify-api-key
     availability:
       - RUNTIME
   ```

3. Let the backend read it:
   `firebase apphosting:secrets:grantaccess geoapify-api-key --backend transit-life --location europe-west4`
4. Optional: set `GEOAPIFY_DAILY_BUDGET` (default 2,500 a day, under the free plan's 3,000).
5. Roll out, then check that `/api/places?text=berlin` answers 200 with `attribution`.

## Roll back

Firebase console → App Hosting → the backend → Rollouts → roll back to an earlier build.
