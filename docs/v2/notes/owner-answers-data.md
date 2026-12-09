# Owner answers, data side (2026-12-09)

How the data layer (`src/server`, `src/app/api`, `src/data`, `public/samples`) applies the
owner's morning answers 1, 7 and 8, and the follow-ups the same day (rate limits, route cities).
Decisions first, then what the editor must do, then what is left for the owner.

## Answer 1: the London sample is gone

- **Removed:** `public/samples/london-underground.json`, its `index.json` entry and its
  `ATTRIBUTION.md` section; the London plan and the BODS terms in
  `src/server/samples/convert.ts`; the two London Transitland recordings in
  `src/server/transitland/fixtures/`; `src/poster/dev/fixtures/sample-london-underground.json`
  and its `SAMPLE_IDS` entry. The dev preview's `framed` showcase now shows `berlin-bus`
  ("Berlin by Bus").
- **Tests keep their intent on Berlin data:**
  - Route dedupe (one record per timetable plus a short variant with another Onestop id): BVG's
    U1 and U2 records from the U-Bahn recording, copied that way (`normalize.test.ts`).
  - An operator with no short name: the BVG record with `short_name` null or blank.
  - "Uses the given color when the feed has none": tram M10 (no color in the feed).
  - "X Station" + "X Underground Station" merge: a small synthetic case (live UK feeds still name
    stations both ways).
  - Sample, provider and hook tests expect the BVG sample only; `samples.test.ts` also checks
    that `public/samples/` ships no JSON file the index does not list.
  - `e2e/data.spec.ts` expects one sample network.
  - `e2e/editor-network.spec.ts` switches between a **stubbed live** London network
    (`page.route` on our own `/api/*`, a made-up six-stop Bakerloo line) and the BVG sample. The
    test's intent is unchanged (the map frames the city, the text follows the network unless the
    user wrote their own), and it now also covers picking a live network end to end.
- **Live London through Transitland is unaffected.** Nothing in the code special-cased London.
  Live UK data still prints the feed's own credit from its Transitland license record.
- **"london" left in the repo** (none in the data-owned paths):
  - `e2e/editor-network.spec.ts`: the stubbed live network, on purpose.
  - `src/domain/ids.test.ts:44`: a valid live Onestop id; fine to keep (domain owner).
  - `docs/v2/DECISIONS.md` lines 40, 51, 166, 185; `docs/v2/QUESTIONS.md` lines 6, 18, 24, 42,
    60, 66; `docs/v2/notes/fix-security.md` lines 80, 98-99, 113. The orchestrator owns these.
    QUESTIONS lines 6 and 60 (London license, BODS registration) are answered by answer 1. Line
    60's registration question still applies to **live** UK data, if the app is used with it.

## Answer 7: interchanges

- **Rule** (`sameStation` in `src/data/to-poster.ts`, used by `toPosterStops` and
  `mergePosterStops`). Two stops are one station when:
  - their base names are equal and they are within `PLATFORM_MERGE_METERS` (250 m, unchanged); or
  - one base name starts with the other and they are within `PREFIX_MERGE_METERS` (300 m; first
    150 m, raised by the owner the same day, see below).
- **Base name** (`baseName`): lower case, without trailing qualifiers: "(Berlin)", "Bhf",
  "Underground Station", and now DELFI's bracketed notes ("[Tram]", "[Pos 7 Endstelle]").
- **Starts with** (`startsWithName`): the shorter base name must be at least 4 characters, and
  the longer one must go on after a word boundary. "s+u alexanderplatz bhf/memhardstr." starts
  with "s+u alexanderplatz"; "u kurfürstendamm" does not start with "u kurfürsten".
- A route's stops are compared with the first stop of each station, not chained, so a street of
  "Hauptstr./…" stops never collapses into one. A merged stop keeps the existing stop's place and
  label; within one route the shortest label wins.
- **On the bundled sample** the prefix rule merges:
  - U Eberswalder Str. with "/Pappelallee";
  - U Weinmeisterstr. with "/Gipsstr.";
  - S+U Zoologischer Garten Bhf with "/Jebensstr.";
  - U Hermannplatz with "/Urbanstr." and "/Sonnenallee";
  - Philharmonie with "Philharmonie Süd";
  - S+U Lichtenberg Bhf with "/Siegfriedstr.";
  - S+U Alexanderplatz Bhf with "/Dircksenstr.", "/Gontardstr." (204 m), "/Grunerstr." (189 m)
    and "/Memhardstr.";
  - Riesaer Str. with "/Louis-Lewin-Str." (205 m), Roseneck with "Roseneck/Teplitzer Str."
    (203 m).
- **300 m, not 150 m (owner follow-up, 2026-12-09).** At 150 m the owner's own example did not
  merge: DELFI puts bus 100's "S+U Alexanderplatz Bhf/Memhardstr." about 280 m from the U2's "S+U
  Alexanderplatz Bhf" (a test checks this real pair). Stops on one street just past 300 m stay
  two: "Zingster Str." and "Zingster Str./Ribnitzer Str." (312 m), "S+U Lichtenberg Bhf" and
  "/Gudrunstr." (303 m). Names that share nothing never merge, however close: Breitscheidplatz
  stays apart from S+U Zoologischer Garten, 264 m away (tested). The same-name rule stays at
  250 m.
- **Not merged:** "U Alexanderplatz (Berlin) [Tram]" and "S+U Alexanderplatz Bhf", because "u" and
  "s+u" differ. Ignoring the mode prefix ("S+U", "U", "S") would merge them. It would also widen
  the same-name rule, so it is left for the owner.

## Answer 8: stops off the drawn line

- **API (data side):**
  - `offLineStopIds(route: PosterRoute, stops: StopSummary[]): string[]` in
    `src/data/to-poster.ts`. It returns the ids of the poster stops `toPosterStops(stops, …)`
    makes that are off the route's drawn line (its longest line, as `toPosterRoute` keeps): none
    of the station's platforms is within `OFF_LINE_METERS` (60 m). The ids come in route order.
    A route without a line returns none.
  - `loadPosterRoute()` returns it as `LoadedRoute.offLineStopIds: string[]` next to `route` and
    `stops`.
  - Why ids beside the stops, not a flag on them: `stops` stay `PosterStop[]`, so nothing extra
    leaks into a saved poster, and the editor compiles before and after `stop.visible` lands.
  - Why "any platform": a station whose platform pair straddles a wide street is still on the
    line. A merged stop's middle point may sit farther off than either platform.
- **On the bundled sample:** no U-Bahn stop is off its line. Buses have 0 to 4. Trams have many:
  M1 22 of 53, M2 14 of 42, M4 18 of 49, M5 38 of 79, M6 6 of 44, M8 32 of 72, M10 10 of 44,
  M13 7 of 47.
  Transitland lists every stop any trip serves, so these are mostly branches and depot runs
  ("Betriebshof …"). In each case the drawn (longest) line is also the line with the most stops
  near it, so choosing the line differently would not help. Some real stops are still hidden:
  M10's longest line misses its Warschauer Str. end. The note and "show" in the editor cover
  that.
- Several stops that are on their line sit 30 to 55 m from the simplified sample lines (wide
  streets, stops in side bays), so 60 m is about as tight as the threshold can go.

## What the editor must do (other agent: `src/domain`, `src/editor`)

1. **Schema:** once `stop.visible` is in `posterStopSchema`, `toPosterStops` must emit it. Add
   `visible: true,` to the object it returns in `src/data/to-poster.ts`, next to `dot: null`.
   That is a one-line change at merge time. `frameNetwork` in `src/editor/actions.ts` builds stops
   too, and needs the same line.
2. **Start off-line stops hidden.** In `RoutesStep.toggle`, pass `loaded.offLineStopIds` to
   `addRoute(poster, route, stops, offLineStopIds = [])`. `addRoute` sets `visible: false` on the
   stops it adds whose id is in the list and was not on the poster before:

   ```ts
   const before = new Set(poster.stops.map((s) => s.id));
   const hide = new Set(offLineStopIds);
   const stops = mergePosterStops(poster.stops, incoming).map((s) =>
     !before.has(s.id) && hide.has(s.id) ? { ...s, visible: false } : s,
   );
   ```

   A stop the poster already has (same id, or the same station from another route) keeps its
   visibility. Hidden stops still count toward the 1,000-stop cap (answer 17), so
   `addRouteProblem` stays as it is.

3. **The note.** When `offLineStopIds.length > 0`, show an info toast or a line in the Stops
   step: "{n} stops of {route} are off the line the poster draws (a branch or variant), so they
   start hidden. Show them in Stops." The Stops step needs a show/hide control per stop, and
   could offer "Show all".

## Follow-up: fairer rate limits

The owner hit "You have loaded a lot of live data…" after browsing BVG and then opening Dan
(`o-sv8y-דן`), whose route list alone is up to 25 upstream pages.

- **Per client** (`src/server/context.ts`): upstream burst 60 (was 30), then 1 call per 10 s (was
  1 per 30 s); daily share 40 % of the budget (was 20 %), so 120 of the default 300.
- **Unchanged:** everyone's bucket (60 burst, 1/s), the per-client request limit (60 burst, 1/s,
  cache hits included) and the daily budget (`TRANSITLAND_DAILY_BUDGET`, default 300).
- One client's burst can now use everyone's burst too: another client then waits about a second
  for the global bucket to refill (tested).
- `docs/v2/DECISIONS.md` line 178 still states the old numbers (30 burst, 1 per 30 s, a fifth of
  the day). This note replaces it; `docs/v2/notes/fix-security.md` is updated.

## Follow-up: no per-client limits on the development server

- On `pnpm dev` (`next dev`, NODE_ENV `development`) the API skips the per-client request
  limit, the per-client upstream bucket and the daily share. Everyone's bucket (60 burst, 1/s,
  Transitland's pace) and the daily budget still apply. The server logs "Development server:
  per-client rate limits are off" once.
- **It cannot switch on in a production build.** `isDevServer()` in `src/server/context.ts`
  reads `process.env.NODE_ENV` written exactly like that, and `next build` replaces that
  expression with "production". The built server chunk holds `clientLimits:!0` and no
  "development" at all (checked in `.next/server`). So even `NODE_ENV=development next start`
  keeps the limits. `next build` itself refuses to run with NODE_ENV `development`.
- `/api/status` now also says `clientLimits` (true except on the development server). The e2e
  suite, which runs `next start`, asserts it is true. Unit tests cover both modes:
  `context.test.ts` (which mode is picked), `handlers.test.ts` (a client is never refused on the
  dev server, but the daily budget still stops it) and `upstream-budget.test.ts`.

## Follow-up: each route's city in the route list

- Transitland has no city per route, but Israeli feeds (all from the Ministry of Transport's
  GTFS, such as Dan, `o-sv8y-דן`) write both ends with their cities into `route_long_name`:
  `<origin stop>-<origin city><-><destination stop>-<destination city>-<direction code>`.
- `routeEnds(longName)` in `src/data/route-city.ts` (pure) reads it strictly: exactly one `<->`;
  the destination side must end in `-<digits>`, dropped first; each side's city is after its
  last hyphen, so stop names may hold hyphens. Anything else gives null.
- **Fields** (type `ListedRoute` in `src/data/route-city.ts`, exported from `@/data/provider`):
  `ListedRoute extends RouteSummary` with optional `city?: string` ("בני ברק", or "פתח תקוה →
  בת ים" when the ends differ) and `endpoints?: string` ("origin stop ↔ destination stop").
  Both are missing when the name does not match (every BVG route, the samples).
- `AppNetworkProvider.listRoutes` returns `ListedRoute[]` for live routes and samples alike, so
  `useRoutes()` is `AsyncState<ListedRoute[]>`. It is computed in the browser from `longName`:
  `RouteSummary` is in `src/domain` (not ours), and the client's zod parse of `/api/routes`
  would drop extra fields sent by the server.
- **Tech debt:** Generic route city for non-Israeli feeds: nearest populated place (e.g. GeoNames
  cities15000, CC BY) for the route's first/last stop, server-side. (There is no
  `docs/v2/TECH-DEBT.md` on this branch's base, so it is logged here.)
