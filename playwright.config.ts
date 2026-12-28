import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * End-to-end tests against a production build, with Firestore and Auth on
 * the local emulators. Run them with `pnpm test:e2e` (which starts the
 * emulators and sets their env vars).
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      // The installed Chrome locally; Playwright's Chromium in CI.
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.CI ? undefined : "chrome",
      },
    },
  ],
  webServer: {
    command: `pnpm build && pnpm start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      GCLOUD_PROJECT: "demo-transitlife",
      NEXT_PUBLIC_MAPBOX_TOKEN: "pk.e2e",
      NEXT_PUBLIC_FIREBASE_API_KEY: "e2e",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "localhost",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-transitlife",
      NEXT_PUBLIC_FIREBASE_APP_ID: "e2e",
    },
  },
});
