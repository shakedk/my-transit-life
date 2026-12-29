# Deploy: Firebase App Hosting

Production runs on Firebase App Hosting, project `transitlife-67250`. App Hosting builds the
repo from GitHub with Cloud Build and runs it on Cloud Run. `apphosting.yaml` holds the run
settings and the environment. Values set in the Firebase console win over that file.

## Before the first rollout (owner)

App Hosting needs the Blaze (pay as you go) plan. With `minInstances: 0` there is no cost
while nobody uses the app.

1. **Names.** Choose the backend ID (for example `transit-life`) and the region (the one closest
   to the users that the console offers). The backend's URL will be
   `https://<backend>--transitlife-67250.<region>.hosted.app`; the console confirms it in step 4.

2. **Production Mapbox token.** In Mapbox, make a new public token ("TransitLife Prod"). Restrict
   it to the backend's URL, and later also to the custom domain. Do not use the dev token: it
   allows only localhost.

3. **Secrets.** Run these in the repo, signed in to the Firebase CLI:

   ```sh
   firebase apphosting:secrets:set transitland-api-key   # the Transitland key
   firebase apphosting:secrets:set mapbox-public-token   # the token from step 2
   ```

4. **Backend.** Firebase console → App Hosting → Create backend, with the names from step 1:
   - Repository `shakedk/my-transit-life`, root directory `/`, live branch `main`.
   - Automatic rollouts: on (every merge to `main` deploys).
   - Node.js 24 (`package.json` requires 24 or newer).

5. **Access.** Let the backend read the secrets:

   ```sh
   firebase apphosting:secrets:grantaccess transitland-api-key --backend <backend>
   firebase apphosting:secrets:grantaccess mapbox-public-token --backend <backend>
   ```

   Then start a rollout from the console (the first one fails without access).

## Check after the first rollout

- `/`, `/editor` and `/api/status` answer 200. The logs have no "invalid values" message from
  the start-up check (`src/server/env.ts`).
- The browser console shows no Content-Security-Policy errors. The nonce comes from
  `src/proxy.ts`, and Firebase says Next's proxy is not yet the same on every host.
- The build log shows pnpm 12 (from `packageManager`) and `pnpm install --frozen-lockfile`.
- A Mapbox background draws on the hosted URL.

## Open

- **Client addresses for rate limits.** `TRUST_PROXY=none` means every client shares one
  rate-limit bucket. App Hosting puts a CDN and Google load balancers in front of Cloud Run.
  Google does not document how many there are, so no `X-Forwarded-For` hop count is safe. A
  third party reports an `x-fah-client-ip` header set by App Hosting, but Google does not
  document it. Decide after a test on the live backend.
- **One instance.** `maxInstances: 1` keeps the rate limits and the daily Transitland budget
  correct (they are in memory). Raise it only with the shared store (TECH-DEBT).

## Roll back

Firebase console → App Hosting → the backend → Rollouts → roll back to an earlier build.
