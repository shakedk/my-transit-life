# Sample network data: licenses and attribution

The app ships two small sample networks so that it works, and every test runs, with no API key.
`index.json` lists them; each network's `attribution` field holds the credit the poster shows.

| Network (sample id)                                                       | Files                                                      |
| ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Berliner Verkehrsbetriebe, BVG (`o-u33d-berlinerverkehrsbetriebe~sample`) | `berlin-ubahn.json`, `berlin-tram.json`, `berlin-bus.json` |
| London Underground, TfL (`o-gcpv-londonundergroundtfl~sample`)            | `london-underground.json`                                  |

All data was fetched on **2026-12-08** from the Transitland REST API v2
(https://transit.land/api/v2/rest), which republishes GTFS feeds. The extracts were trimmed (up
to 8 routes per file, geometry simplified with Douglas-Peucker, 5 decimals), then converted to
the app's own format by `src/server/samples/convert.ts` (lines cleaned and ordered longest first,
stops sorted along the route). Redistribution status below is taken from the `license` object of
the Transitland feed record. Each file's `source.license` repeats it.

| File                      | Operator                                                       | Source feed                                        | License                                       |
| ------------------------- | -------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------- |
| `berlin-ubahn.json`       | BVG `o-u33d-berlinerverkehrsbetriebe` (U-Bahn, route_type 400) | `f-delfi~de` (colors from the VBB feed, see below) | CC BY 4.0                                     |
| `berlin-tram.json`        | BVG (tram, route_type 900)                                     | `f-delfi~de`                                       | CC BY 4.0                                     |
| `berlin-bus.json`         | BVG (bus, route_type 700)                                      | `f-delfi~de`                                       | CC BY 4.0                                     |
| `london-underground.json` | London Underground (TfL) `o-gcpv-londonundergroundtfl`         | `f-bus~dft~gov~uk`                                 | DfT Bus Open Data terms, redistribution `yes` |

## Berlin (DELFI feed `f-delfi~de`)

- Transitland license fields: `redistribution_allowed: yes`, `commercial_use_allowed: yes`,
  `create_derived_product: yes`, `use_without_attribution: no`, `share_alike_optional: no`.
- License: Creative Commons Attribution 4.0, https://creativecommons.org/licenses/by/4.0/
- Source URL: https://gtfs-source-feeds.transit.land/delfi-germany.zip (via
  https://www.opendata-oepnv.de), feed record https://www.transit.land/feeds/f-delfi~de
- **Required attribution text (verbatim from the feed record):**
  > Data source: DELFI e.V. (www.delfi.de), via www.opendata-oepnv.de, licensed under CC BY 4.0.
  > Contains shapes derived from OpenStreetMap, (c) OpenStreetMap contributors, available under
  > the Open Database License.
- The shapes are OSM-derived, so the credit above (shown on every poster made from this network)
  also names OpenStreetMap contributors (ODbL).
- Feed version used: sha1 `be159eac8e63e03f91a5a3138450368bb5073529`, fetched by Transitland
  2026-12-02.
- `route_color` / `route_text_color` for the U-Bahn lines are copied from the same operator's
  routes in the VBB-published feed
  (`f-u3-günterangergüterverkehrsgmbh~coomnibusvermietungkg~fritzbeh`, source
  https://unternehmen.vbb.de/gtfs, dataset page
  https://unternehmen.vbb.de/digitale-services/datensaetze/). Its Transitland license record says
  `spdx_identifier: CC-BY-4.0`, `create_derived_product: yes`, but `redistribution_allowed` is
  empty and it has no attribution text. Only the six-digit color values are taken from it.
  Credit (also in the network's attribution): "Verkehrsverbund Berlin-Brandenburg (VBB), CC BY
  4.0".

## London Underground (feed `f-bus~dft~gov~uk`)

- Transitland license fields: `redistribution_allowed: yes`, `commercial_use_allowed: yes`,
  `create_derived_product: yes`, `use_without_attribution: yes`, `share_alike_optional: yes`,
  `spdx_identifier` empty. Terms: https://data.bus-data.dft.gov.uk/guidance/requirements/
- Feed: "United Kingdom Department for Transport Bus Open Data Service",
  https://www.transit.land/feeds/f-bus~dft~gov~uk ; feed version sha1 in the file's
  `source.feed_version_sha1`, fetched by Transitland 2026-11-27.
- No attribution is required by the feed record. The credit we show anyway: "Contains data from
  the UK Department for Transport Bus Open Data Service (BODS), https://data.bus-data.dft.gov.uk/
  , as published on Transitland (transit.land)."
- Caveat: the Transitland record has no SPDX id or explicit license text (the terms page above
  is the DfT BODS terms). The owner may want to confirm the terms before the repo goes public
  (see docs/v2/QUESTIONS.md). Easy fallback: drop this file and its entry in `index.json`.
