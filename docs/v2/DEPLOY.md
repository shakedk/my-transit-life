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

## Print files bucket (created 2026-12-31, owner's OK)

Done on 2026-12-31: steps 1–3 below, plus Service Account Token Creator on `$SA` for
`transitlifeco@gmail.com` (local signing, step 5). Not done yet: step 4 (no backend runs now).
`gcloud` on the owner's Mac is in `~/google-cloud-sdk` with its own Python
(`~/.local/bin/gcloud` sets `CLOUDSDK_PYTHON`), logged in as `transitlifeco@gmail.com`.

The shop's print files go to a private Cloud Storage bucket (`src/server/shop/cloud-files.ts`).
The browser uploads with a signed PUT link (Cloud Run takes at most 32 MB per request; an A1 file
can be larger); Printful downloads with a signed GET link. Without `PRINT_FILES_BUCKET`, files stay
in the server's memory and Printful stays fake. Steps, project `transitlife-67250`:

1. Create the bucket, private, in the backend's region:

   ```sh
   gcloud storage buckets create gs://transitlife-67250-print-files \
     --project=transitlife-67250 --location=europe-west4 \
     --uniform-bucket-level-access --public-access-prevention
   ```

2. Let browsers on our site upload (CORS), and delete files after 30 days (lifecycle):

   ```sh
   cat > /tmp/cors.json <<'JSON'
   [{"origin": ["https://transitlife.co", "http://localhost:3000"],
     "method": ["PUT"],
     "responseHeader": ["Content-Type", "x-goog-content-length-range"],
     "maxAgeSeconds": 3600}]
   JSON
   cat > /tmp/lifecycle.json <<'JSON'
   {"rule": [{"action": {"type": "Delete"}, "condition": {"age": 30}}]}
   JSON
   gcloud storage buckets update gs://transitlife-67250-print-files \
     --cors-file=/tmp/cors.json --lifecycle-file=/tmp/lifecycle.json
   ```

3. Let the backend's service account use the bucket and sign links as itself (no key file):

   ```sh
   SA=firebase-app-hosting-compute@transitlife-67250.iam.gserviceaccount.com
   gcloud storage buckets add-iam-policy-binding gs://transitlife-67250-print-files \
     --member=serviceAccount:$SA --role=roles/storage.objectAdmin
   gcloud iam service-accounts add-iam-policy-binding $SA \
     --member=serviceAccount:$SA --role=roles/iam.serviceAccountTokenCreator
   ```

4. Add to `apphosting.yaml` under `env`: `PRINT_FILES_BUCKET` (value
   `transitlife-67250-print-files`, runtime), and the Printful token as a secret (`firebase
   apphosting:secrets:set printful-api-token`, then `grantaccess` like the Geoapify key).
5. Local development: signing needs a service account. Use
   `gcloud auth application-default login --impersonate-service-account=$SA` (your account needs
   Service Account Token Creator on `$SA`), and set `PRINT_FILES_BUCKET` in `.env.local`.

## Orders and invite codes in Firestore (code ready; turn on at deploy)

`SHOP_STORE=firestore` keeps orders (`shop_orders`) and invite codes (`shop_invites`) in the
project's existing `(default)` database (Native mode, `eur3`, made for v1). Nothing new to create.

- **Rules:** the live rules (2022) deny every browser read and write (`allow read, write: if
  false`). The server uses its service account, which rules do not apply to. Keep it so.
- **Access (needs the owner's OK):** the backend's service account needs Firestore access:
  `gcloud projects add-iam-policy-binding transitlife-67250
  --member=serviceAccount:firebase-app-hosting-compute@transitlife-67250.iam.gserviceaccount.com
  --role=roles/datastore.user`. Local runs with the impersonated account need the same.
- **apphosting.yaml:** `SHOP_STORE=firestore` (runtime).
- **Codes:** `SHOP_STORE=firestore pnpm shop:invites 5` writes the hashes to Firestore with your
  application-default credentials.

## Printful webhook (after the site is live)

Printful tells us when the owner confirms a draft, when an order ships (with tracking) and when
one is canceled or fails: `POST /api/shop/printful/webhook?secret=…`. The order page then shows
it. Steps, once the site has its public origin:

1. `pnpm shop:printful-webhook https://transitlife.co` prints a new secret. Store it:
   `firebase apphosting:secrets:set printful-webhook-secret`, add
   `PRINTFUL_WEBHOOK_SECRET` (secret `printful-webhook-secret`, runtime) to `apphosting.yaml`, and
   `grantaccess` as for the other secrets.
2. Roll out, then run `PRINTFUL_WEBHOOK_SECRET=… PRINTFUL_API_TOKEN=… pnpm shop:printful-webhook
   https://transitlife.co --apply`. Printful keeps one webhook URL per store; this replaces any
   other.

Printful v1 signs nothing, so the secret in the URL is the only proof; the server also never
trusts the body: it reads the order back from Printful's API before it changes anything.

## Roll back

Firebase console → App Hosting → the backend → Rollouts → roll back to an earlier build.
