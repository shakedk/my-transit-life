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

## London Underground (feed `f-bus~dft~gov~uk`)

- Transitland license fields: `redistribution_allowed: yes`, `commercial_use_allowed: yes`,
  `create_derived_product: yes`, `use_without_attribution: yes`, `share_alike_optional: yes`,
  `spdx_identifier` empty. Terms: https://data.bus-data.dft.gov.uk/guidance/requirements/
- Feed: "United Kingdom Department for Transport Bus Open Data Service",
  https://www.transit.land/feeds/f-bus~dft~gov~uk ; feed version sha1 in the file's
  `source.feed_version_sha1`, fetched by Transitland 2026-11-27.

### The terms, as far as we could check them (2026-12-09)

- **License: Open Government Licence v3.0**
  (https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). The DfT's bus open
  data consultation response says BODS data may be reused free of charge under the OGL. The OGL
  asks for its attribution statement: "Contains public sector information licensed under the
  Open Government Licence v3.0."
- **Conditions for apps:** The Public Service Vehicles (Open Data) (England) Regulations 2020
  (SI 2020/749), regulation 16, https://www.legislation.gov.uk/uksi/2020/749/regulation/16/made.
  Someone who uses the data in an app must:
  - say the information was taken from the Bus Open Data Service website;
  - say the Secretary of State cannot guarantee its accuracy or quality;
  - not suggest the Secretary of State endorses the app;
  - publish the date the data file was created;
  - register before using it in an app (reg. 16(2)): name, phone, address and email, given to
    the Secretary of State (DfT). **Not done**: an owner decision (docs/v2/QUESTIONS.md).
- **The credit every London poster prints** (`index.json`):

  > Contains data from the UK Department for Transport Bus Open Data Service (BODS),
  > https://data.bus-data.dft.gov.uk/ , as published on Transitland (transit.land). Contains
  > public sector information licensed under the Open Government Licence v3.0. The Secretary of
  > State cannot guarantee the accuracy or quality of this information. Data as published on
  > 2026-11-27.

  The date is Transitland's fetch of the feed version: the nearest thing to the file's creation
  date that we have.

- `london-underground.json` itself is offered under the OGL v3.0, with the statement above.
- **Not verified:**
  - The BODS terms page (above) refused automated fetches, so the OGL claim rests on the DfT
    consultation response and on GOV.UK.
  - The Underground records in a "bus" feed probably come from the Traveline National Dataset,
    which is also published under the OGL, but we did not confirm where DfT got them. TfL's own
    open-data terms ("Powered by TfL Open Data") do not apply to this copy, as far as we know.
  - The owner should confirm both before the repo goes public, or drop this file and its entry in
    `index.json` (the Berlin U-Bahn is the fallback metro sample).
