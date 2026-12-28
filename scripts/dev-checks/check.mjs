import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const urls = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", headless: true });
for (const path of urls) {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 1000 },
  });
  const errors = [],
    blocked = [];
  page.on("pageerror", (e) =>
    errors.push(
      "pageerror: " +
        e.message +
        " @ " +
        (e.stack || "").split("\n").slice(1, 4).join(" | ").slice(0, 300),
    ),
  );
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text().slice(0, 200));
  });
  // Block every write to our API, so the check does not change Firestore.
  await page.route("**/api/**", (r) => {
    const q = r.request();
    if (
      q.method() === "GET" ||
      (q.method() === "POST" && new URL(q.url()).pathname === "/api/poster")
    )
      return r.continue();
    blocked.push(
      q.method() +
        " " +
        new URL(q.url()).pathname +
        " " +
        (q.postData() || "").slice(0, 80),
    );
    return r.fulfill({ status: 200, body: "" });
  });
  await page.goto("http://localhost:3003" + path, {
    waitUntil: "load",
    timeout: 60000,
  });
  await page.waitForTimeout(8000);
  const counts = await page.evaluate(() => ({
    tiles: document.querySelectorAll(".leaflet-tile-loaded").length,
    paths: document.querySelectorAll("path.leaflet-interactive").length,
    draggables: document.querySelectorAll(".react-draggable").length,
    enabled: [...document.querySelectorAll(".react-draggable")].filter(
      (e) => !e.closest("[class*=disabled]"),
    ).length,
  }));
  await page.addStyleTag({
    content:
      "nextjs-portal { display: none !important; pointer-events: none !important; }",
  });
  const drags = [];
  const n = await page.locator(".react-draggable").count();
  for (let k = 0; k < n; k++) {
    const el = page.locator(".react-draggable").nth(k);
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const box = await el.boundingBox();
    if (!box) {
      drags.push(k + ": no box");
      continue;
    }
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    const onTop = await el.evaluate(
      (e, [x, y]) => {
        const t = document.elementFromPoint(x, y);
        return e.contains(t)
          ? "yes"
          : t
            ? t.tagName + "." + String(t.className).slice(0, 40)
            : "offscreen";
      },
      [cx, cy],
    );
    const before = await el.evaluate((e) => e.style.transform);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await el.evaluate((e) => e.style.transform);
    drags.push(
      `${k}: box=${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)}x${Math.round(box.height)} onTop=${onTop} ${before} -> ${after}`,
    );
  }
  const drag = drags;
  console.log(
    JSON.stringify(
      { path, ...counts, drag, blocked, errors: [...new Set(errors)] },
      null,
      1,
    ),
  );
  await page.screenshot({
    path: `/tmp/mtl-scripts/${path.replace(/\W+/g, "_")}.png`,
  });
  await page.close();
}
await browser.close();
