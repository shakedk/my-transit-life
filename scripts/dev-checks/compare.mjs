import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const ids = process.argv.slice(2);
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
for (const id of ids) {
  for (const engine of ["leaflet", "gl"]) {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 1000 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text().slice(0, 160));
    });
    await page.route("**/api/**", (r) =>
      r.request().method() === "GET"
        ? r.continue()
        : r.fulfill({ status: 204 }),
    );
    await page.goto(
      `http://localhost:3003/posters/${id}?printMode=true${engine === "gl" ? "&map=gl" : ""}`,
      { waitUntil: "load" },
    );
    await page.waitForTimeout(9000);
    const sel = engine === "gl" ? ".mapboxgl-map" : ".leaflet-container";
    const el = page.locator(sel).first();
    const box = (await el.count()) ? await el.boundingBox() : null;
    if (box)
      await page.screenshot({
        path: `/tmp/mtl-scripts/cmp-${id}-${engine}.png`,
        clip: box,
        fullPage: true,
      });
    console.log(
      JSON.stringify({
        id,
        engine,
        box: box && [Math.round(box.width), Math.round(box.height)],
        errors: [...new Set(errors)].filter(
          (e) => !/429|Failed to load resource/.test(e),
        ),
      }),
    );
    await page.close();
  }
}
await browser.close();
