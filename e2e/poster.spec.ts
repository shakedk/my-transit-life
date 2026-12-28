import { expect, type Page, test } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  clearAuth,
  clearFirestore,
  PROJECT_ID,
  signUp,
} from "../src/server/testing/emulators";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("run the e2e tests with `pnpm test:e2e`");
}
const db = () =>
  getFirestore(getApps()[0] ?? initializeApp({ projectId: PROJECT_ID }));

let ann: { uid: string; idToken: string };
let bob: { uid: string; idToken: string };
let posterId: string;

test.beforeAll(async () => {
  await clearFirestore();
  await clearAuth();
  ann = await signUp("ann@example.com");
  bob = await signUp("bob@example.com");
  const now = new Date().toISOString();
  const ref = await db().collection("posters").add({
    layout: "posterGeoLogo",
    routeId: "tflVictoria",
    ownerId: ann.uid,
    created: now,
    updated: now,
  });
  posterId = ref.id;
});

test.beforeEach(async ({ page }) => {
  // Only our own server: no map tiles or fonts from the internet.
  await page.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === "localhost" ? route.continue() : route.abort();
  });
});

async function signIn(page: Page, idToken: string) {
  const response = await page.request.post("/api/session", {
    data: { idToken },
    headers: { origin: "http://localhost:3100" },
  });
  expect(response.status()).toBe(204);
}

async function openPoster(page: Page) {
  await page.goto(`/posters/${posterId}`);
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await expect(page.locator(".react-draggable")).toHaveCount(4);
}

/** Drags an element by (dx, dy) and returns its CSS transform afterwards. */
async function drag(page: Page, index: number, dx: number, dy: number) {
  const element = page.locator(".react-draggable").nth(index);
  const box = await element.boundingBox();
  if (!box) throw new Error("element has no box");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
  return element.evaluate((e) => (e as HTMLElement).style.transform);
}

test("the home page and the route list load", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Transit Life" }),
  ).toBeVisible();
  await page.goto("/routeSelector");
  await expect(
    page.getByRole("button", { name: "London Victoria Line" }).first(),
  ).toBeVisible();
});

test("a signed-out visitor sees the poster read-only", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(`${r.method()} ${r.url()}`);
  });
  await openPoster(page);
  await expect(
    page.getByText("View only: only this poster's owner can edit it."),
  ).toBeVisible();
  expect(await drag(page, 1, 60, 40)).toBe("translate(0px, 0px)");
  expect(writes).toEqual([]);
});

test("the owner's drag is saved and still there after a reload", async ({
  page,
}) => {
  await signIn(page, ann.idToken);
  await openPoster(page);
  await expect(page.getByRole("button", { name: "Finish" })).toBeVisible();

  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "PUT" &&
      r.url().includes(`/api/posters/${posterId}`),
  );
  const transform = await drag(page, 1, 60, 40);
  expect(transform).toBe("translate(60px, 40px)");
  expect((await saved).status()).toBe(204);

  await openPoster(page);
  await expect
    .poll(() =>
      page
        .locator(".react-draggable")
        .nth(1)
        .evaluate((e) => (e as HTMLElement).style.transform),
    )
    .toBe(transform);
});

test("another user can't edit the poster", async ({ page }) => {
  await signIn(page, bob.idToken);
  await openPoster(page);
  await expect(
    page.getByText("View only: only this poster's owner can edit it."),
  ).toBeVisible();
  const response = await page.request.put(`/api/posters/${posterId}`, {
    data: { elements: { logo: { x: 1, y: 1 } } },
    headers: { origin: "http://localhost:3100" },
  });
  expect(response.status()).toBe(403);
});

test("the WebGL map (?map=gl) draws one canvas in the map area", async ({
  page,
}) => {
  await page.goto(`/posters/${posterId}?map=gl`);
  const map = page.locator(".mapboxgl-map");
  await expect(map).toBeVisible();
  await expect(map.locator("canvas")).toHaveCount(1);
  await expect(page.locator(".leaflet-container")).toHaveCount(0);
});

test("an unknown poster is a 404", async ({ page }) => {
  const response = await page.goto("/posters/doesNotExist1");
  expect(response?.status()).toBe(404);
});
