# Questions for the owner

Each question has the assumption we took meanwhile, so nothing is blocked.

- **Selling prints with a Mapbox basemap.** Mapbox's terms appear to need written confirmation before map images are sold as large printed products (export research, 2026-12-08; the product-terms PDF could not be fetched, so verify). Do you have that, or should paid posters default to the plain/our-own background? _Assumption meanwhile:_ v1 has no payments, so we only show the required Mapbox logo and "© Mapbox © OpenStreetMap" attribution on Mapbox posters.
- **London sample data license.** The London Underground sample comes from a DfT Bus Open Data feed on Transitland, which says redistribution is allowed and attribution is not required, but it has no SPDX license id. Are you comfortable publishing it in this public repo? *Assumption meanwhile:* keep it, with attribution anyway. If not, the Berlin U-Bahn sample (CC BY 4.0, with OSM/ODbL credit) is the fallback metro sample.
- **New Mapbox token.** The old `pk.` token from v1 is revoked (Mapbox returns 401). If you want Mapbox styles, create a new public token restricted to your domains (localhost + production) and put it in `.env.local` as `NEXT_PUBLIC_MAPBOX_TOKEN`. *Assumption meanwhile:* the street background is OpenFreeMap (keyless, OSM), and the Mapbox styles show up only when a valid token is present.

## Phase 1 · foundation

- **Content Security Policy strength.** The CSP allows inline scripts (`'unsafe-inline'`) because Next's bootstrap scripts are inline and a nonce would make every page server-rendered. Is a nonce-based CSP worth that for v1? *Assumption meanwhile:* static pages with `'unsafe-inline'`; no `dangerouslySetInnerHTML` anywhere (lint error), React escapes all text.

## Phase 2 · A data

- **Which feed for live BVG?** DELFI has an explicit CC BY 4.0 attribution text; VBB has the real U-Bahn colors but an empty `redistribution_allowed`. _Assumption meanwhile:_ rank feeds by records, then colors (VBB wins the tie on colors); the network's credit names both feeds.
- **Rate limits vs. the Transitland plan.** The monthly cap of your plan is unknown. _Assumption meanwhile:_ 60 upstream calls a minute per server process and heavy caching; tune `UPSTREAM_LIMIT` in `src/server/context.ts` if the plan allows more or less.
- **Sample network names.** Samples keep the operator's real name ("Berliner Verkehrsbetriebe") with `source: 'sample'`. _Assumption meanwhile:_ the editor shows a "Sample data" badge beside them (and "Live" on live ones) when both appear in a search (done at integration).
- **Recorded fixtures in the public repo** (`src/server/transitland/fixtures/`, ~750 KB) are Transitland answers for BVG and London (open-licensed data, no secrets). _Assumption meanwhile:_ fine to publish; they make the normalisation tests real.
- **Contract wishes (orchestrator).** Move `distanceMeters`/`lineLengthMeters` into `src/domain/geo.ts`, and maybe add `getNetwork` to `NetworkProvider`. _Assumption meanwhile:_ two small copies (`src/server/geo.ts`, `src/data/geometry.ts`; the editor uses the latter), and `getNetwork` stays on `AppNetworkProvider`, where the editor calls it.

## Phase 2 · B map

- **Per-route line widths?** transit-braid draws one width for all routes. _Assumption meanwhile:_ one width (`style.lineWidth`); colors are per route.
- **Stops off the drawn line** (a branch that is not the route's longest part, e.g. London's District to Richmond, Heathrow on the Piccadilly) float unconnected. Should the data layer drop them or the editor warn? _Assumption meanwhile:_ draw them; the user can hide them.
- **Is `/dev/poster` fine in production?** _Assumption meanwhile:_ yes (sample data, `noindex`, `TRANSIT_LIFE_HIDE_DEV_PAGES=1` turns it off); phase 4 can make it opt-in.
- **Mapbox is untested**: the token in `.env.local` still answers 401, yet `basemapChoices` offers the three Mapbox styles whenever the variable is set (they show the fallback color). Its logo is a DOM control, so the export must paint it beside "© Mapbox © OpenStreetMap". _Assumption meanwhile:_ offer Mapbox only with a token; a valid token makes it work; hidden-label settings for Mapbox are by layer name and unverified.

## Phase 2 · C editor

- **Stop visibility in the schema.** Should `PosterStop` get `visible: boolean` (default true)? _Assumption meanwhile:_ hidden = `dot.shape: 'none'` and `label.visible: false`; the renderer draws neither for such a stop (and probably no braid station bar).
- **Sticker flip in the schema.** Should `Sticker` get `flipX: boolean` (default false)? _Assumption meanwhile:_ mirrored images (see DECISIONS).
- **Hidden stops count toward the 1,000-stop cap.** Fine for v1? _Assumption meanwhile:_ yes.

## Phase 2 · integration (data + editor)

- **Interchanges with different stop names.** Stops merge into one station only with the same base name within 250 m, so live bus 100's "S+U Alexanderplatz Bhf/Memhardstr." and U2's "S+U Alexanderplatz Bhf" stay two stops (only Zoologischer Garten merged, verified live 2026-12-09). Should nearby stops with different names merge? _Assumption meanwhile:_ no; the user can hide one of them.

## Phase 2 · integration 2 (map + editor)

- **Whole-network posters hide most labels.** At the default label size (18 units), Berlin's U-Bahn on A3 shows about 30 of 156 names; the rest are hidden to avoid overlaps (the canvas says how many). _Assumption meanwhile:_ keep legible labels and hide the rest; the user selects a stop to show its label, drags labels, hides stops or lowers the label size.
- **Should a layout bring its own fonts?** Swiss looks best with a grotesk (Archivo, Inter); picking a layout keeps the poster's fonts (Bebas Neue by default). _Assumption meanwhile:_ layouts never change fonts.
- **Swiss badge on multi-line posters** shows the lines' shared letter ("U") or their count ("8" for London). _Assumption meanwhile:_ keep B's rule; a custom badge text would need a schema field.


## Phase 4 · S security and data fixes

- **BODS registration.** SI 2020/749 reg. 16(2) asks anyone using Bus Open Data in an app to register with DfT first. Register, or drop the London sample? _Assumption meanwhile:_ keep it; its credit meets the other reg. 16(3) conditions.
- **Several server instances.** The daily budget and the rate limits are per process. For a public deployment, add the platform's WAF rate limit or a shared store (Vercel KV / Upstash)? _Assumption meanwhile:_ in memory; keep `TRANSITLAND_DAILY_BUDGET` low.
