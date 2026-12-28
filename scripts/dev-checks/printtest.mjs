import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const [mode, dsfArg] = process.argv.slice(2);
const dsf = Number(dsfArg ?? 2);
const out = `/tmp/mtl-scripts/print-${mode}-dsf${dsf}`;
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: process.env.SWIFTSHADER
    ? ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]
    : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({
  viewport: { width: 1200, height: 1200 },
  deviceScaleFactor: dsf,
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
page.on("console", (m) => {
  if (m.type() === "error" || /WebGL|context/i.test(m.text()))
    errors.push(m.text().slice(0, 200));
});
await page.route("**/api/**", (r) =>
  r.request().method() === "GET" ? r.continue() : r.fulfill({ status: 204 }),
);
const t0 = Date.now();
if (mode === "deck") {
  await page.goto(
    `http://localhost:3003/lab/print-test?routeId=tlv25&pixelRatio=${dsf}`,
    { waitUntil: "load" },
  );
  await page
    .waitForSelector('#print-test[data-ready="true"]', { timeout: 180000 })
    .catch(() => errors.push("not ready in 180 s"));
} else {
  await page.goto(
    "http://localhost:3003/posters/nKjY45s3vsY0LAkE0mtN?printMode=true",
    { waitUntil: "load" },
  );
  await page.waitForTimeout(15000);
}
const renderMs = Date.now() - t0;
const canvases = await page.evaluate(() =>
  [...document.querySelectorAll("canvas")].map((c) => {
    const r = c.getBoundingClientRect();
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    return {
      cls: c.className.slice(0, 30),
      px: [c.width, c.height],
      buffer: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null,
      css: [Math.round(r.width), Math.round(r.height)],
      maxRenderbuffer: gl ? gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) : null,
      lost: gl ? gl.isContextLost() : null,
    };
  }),
);
const svgPaths = await page.evaluate(
  () => document.querySelectorAll("svg path").length,
);
const tiles = await page.evaluate(() =>
  [...document.querySelectorAll("img.leaflet-tile")]
    .slice(0, 1)
    .map((i) => [i.naturalWidth, i.getBoundingClientRect().width]),
);
// A0 is 841 mm wide; the poster is 4960 CSS px wide.
const cssPerInch = 4960 / (841 / 25.4);
for (const c of canvases)
  c.dpi = Math.round(((c.buffer ?? c.px)[0] / c.css[0]) * cssPerInch);
// A detail crop at native resolution, and the PDF.
const crop =
  mode === "deck"
    ? { x: 1800, y: 2800, width: 700, height: 500 }
    : { x: 1800, y: 2800, width: 700, height: 500 };
await page
  .screenshot({
    path: `${out}-crop.png`,
    clip: crop,
    fullPage: true,
    timeout: 120000,
  })
  .catch((e) => errors.push("crop: " + e.message.slice(0, 120)));
await page
  .screenshot({
    path: `${out}-full.png`,
    fullPage: true,
    scale: "css",
    timeout: 180000,
  })
  .catch((e) => errors.push("full: " + e.message.slice(0, 120)));
const pdfStart = Date.now();
await page
  .pdf({
    path: `${out}.pdf`,
    width: "841mm",
    height: "1189mm",
    printBackground: true,
    scale: 0.64,
    pageRanges: "1",
  })
  .catch((e) => errors.push("pdf: " + e.message.slice(0, 150)));
const pdfMs = Date.now() - pdfStart;
console.log(
  JSON.stringify(
    { mode, dsf, renderMs, pdfMs, canvases, svgPaths, tiles, errors },
    null,
    1,
  ),
);
await browser.close();
