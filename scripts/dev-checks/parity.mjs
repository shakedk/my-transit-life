import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const id = process.argv[2];
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const out = {};
for (const engine of ["leaflet", "gl"]) {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await page.route("**/api/**", (r) =>
    r.request().method() === "GET" ? r.continue() : r.fulfill({ status: 204 }),
  );
  await page.goto(
    `http://localhost:3003/posters/${id}?printMode=true${engine === "gl" ? "&map=gl" : ""}`,
    { waitUntil: "load" },
  );
  await page.waitForTimeout(9000);
  out[engine] = await page.evaluate((engine) => {
    const r = (el) => {
      const b = el.getBoundingClientRect();
      return [
        Math.round(b.x + scrollX),
        Math.round(b.y + scrollY),
        Math.round(b.width),
        Math.round(b.height),
      ];
    };
    const labels = [...document.querySelectorAll("textarea")].map((t) => ({
      text: t.value.slice(0, 20),
      box: r(t),
    }));
    const dots =
      engine === "gl"
        ? [...document.querySelectorAll(".mapboxgl-marker svg")].map(r)
        : [...document.querySelectorAll("img.leaflet-marker-icon")]
            .filter((i) => i.src.startsWith("data:"))
            .map(r);
    return { labels, dots: dots.sort((a, b) => a[0] - b[0] || a[1] - b[1]) };
  }, engine);
  out[engine].errors = errors;
  await page.screenshot({
    path: `/tmp/mtl-scripts/parity-${engine}.png`,
    clip: await page
      .locator(engine === "gl" ? ".mapboxgl-map" : ".leaflet-container")
      .boundingBox(),
    fullPage: true,
  });
  await page.close();
}
const L = out.leaflet,
  G = out.gl;
console.log(
  "labels",
  L.labels.length,
  G.labels.length,
  "| dots",
  L.dots.length,
  G.dots.length,
  "| errors",
  L.errors,
  G.errors,
);
for (const l of L.labels) {
  const g = G.labels.find((x) => x.text === l.text);
  console.log(
    "label",
    JSON.stringify(l.text),
    "leaflet",
    l.box,
    "gl",
    g?.box,
    "dx,dy",
    g && [g.box[0] - l.box[0], g.box[1] - l.box[1]],
  );
}
L.dots.forEach((d, i) => {
  const g = G.dots[i];
  console.log("dot", d, g, g && [g[0] - d[0], g[1] - d[1], g[2] - d[2]]);
});
await browser.close();
