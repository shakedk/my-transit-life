# Questions for the owner

Each question has the assumption we took meanwhile, so nothing is blocked.

- **Selling prints with a Mapbox basemap.** Mapbox's terms appear to need written confirmation before map images are sold as large printed products (export research, 2026-12-08; the product-terms PDF could not be fetched, so verify). Do you have that, or should paid posters default to the plain/our-own background? _Assumption meanwhile:_ v1 has no payments, so we only show the required Mapbox logo and "© Mapbox © OpenStreetMap" attribution on Mapbox posters.
- **London sample data license.** The London Underground sample comes from a DfT Bus Open Data feed on Transitland, which says redistribution is allowed and attribution is not required, but it has no SPDX license id. Are you comfortable publishing it in this public repo? *Assumption meanwhile:* keep it, with attribution anyway. If not, the Berlin U-Bahn sample (CC BY 4.0, with OSM/ODbL credit) is the fallback metro sample.
- **New Mapbox token.** The old `pk.` token from v1 is revoked (Mapbox returns 401). If you want Mapbox styles, create a new public token restricted to your domains (localhost + production) and put it in `.env.local` as `NEXT_PUBLIC_MAPBOX_TOKEN`. *Assumption meanwhile:* the street background is OpenFreeMap (keyless, OSM), and the Mapbox styles show up only when a valid token is present.

## Phase 1 · foundation

- **Content Security Policy strength.** The CSP allows inline scripts (`'unsafe-inline'`) because Next's bootstrap scripts are inline and a nonce would make every page server-rendered. Is a nonce-based CSP worth that for v1? *Assumption meanwhile:* static pages with `'unsafe-inline'`; no `dangerouslySetInnerHTML` anywhere (lint error), React escapes all text.

## Phase 2 · A data

- (none yet)

## Phase 2 · B map

- (none yet)

## Phase 2 · C editor

- (none yet)
