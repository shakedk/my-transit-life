# Sample network data: licenses and attribution

The app ships one small sample network (BVG, Berlin, in three files) so that it works, and every
test runs, with no API key. `index.json` lists it; the network's `attribution` field holds the
credit the poster shows.

| Network (sample id)                                                       | Files                                                      |
| ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Berliner Verkehrsbetriebe, BVG (`o-u33d-berlinerverkehrsbetriebe~sample`) | `berlin-ubahn.json`, `berlin-tram.json`, `berlin-bus.json` |

All data was fetched on **2026-12-08** from the Transitland REST API v2
(https://transit.land/api/v2/rest), which republishes GTFS feeds. The extracts were trimmed (up
to 8 routes per file, geometry simplified with Douglas-Peucker, 5 decimals), then converted to
the app's own format by `src/server/samples/convert.ts` (lines cleaned and ordered longest first,
stops sorted along the route). Redistribution status below is taken from the `license` object of
the Transitland feed record. Each file's `source.license` repeats it.

| File                | Operator                                                       | Source feed                                        | License   |
| ------------------- | -------------------------------------------------------------- | -------------------------------------------------- | --------- |
| `berlin-ubahn.json` | BVG `o-u33d-berlinerverkehrsbetriebe` (U-Bahn, route_type 400) | `f-delfi~de` (colors from the VBB feed, see below) | CC BY 4.0 |
| `berlin-tram.json`  | BVG (tram, route_type 900)                                     | `f-delfi~de`                                       | CC BY 4.0 |
| `berlin-bus.json`   | BVG (bus, route_type 700)                                      | `f-delfi~de`                                       | CC BY 4.0 |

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

### Licenses of the Berlin files, and what the ODbL asks of us

- **`berlin-ubahn.json`, `berlin-tram.json` and `berlin-bus.json` are made available under the
  Open Database License 1.0** (https://opendatacommons.org/licenses/odbl/1-0/). Their route
  shapes come from DELFI's shapes, which are derived from OpenStreetMap data under the ODbL; our
  simplified shapes are a further Derivative Database of that data. Publicly using a Derivative
  Database (shipping it in a public repo and app) triggers share-alike (ODbL 4.4): it must be
  offered under the ODbL. The files' other contents (route and stop names, stop positions, the
  VBB colors) are from DELFI and VBB under **CC BY 4.0** and keep that license and its credit.
- **How to get the derived database (ODbL 4.6):** the files themselves are public in this repo,
  unencrypted (ODbL 4.7), and `src/server/samples/convert.ts` is the algorithm that made them from
  the Transitland records (trimmed to 8 routes per file, Douglas-Peucker, 5 decimals).
- **Notices (ODbL 4.2, 4.3):** this file and each sample's `source.license` keep the notices.
  Posters and exports made from these files are Produced Works: they print the network credit,
  which says "Contains shapes derived from OpenStreetMap, (c) OpenStreetMap contributors,
  available under the Open Database License". That credit must never be cut or hidden on a
  poster.
- Live Berlin data (DELFI through Transitland) carries the same shapes and the same credit, from
  the feed's own attribution text.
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
