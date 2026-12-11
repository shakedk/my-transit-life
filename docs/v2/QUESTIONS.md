# Questions for the owner

Each question has the assumption we took meanwhile, so nothing is blocked. Answered and obsolete questions moved to `DECISIONS.md` (Owner answers · 2026-12-09).

- **Selling prints with a Mapbox basemap.** Mapbox's terms appear to need written confirmation before map images are sold as large printed products (export research, 2026-12-08; the product-terms PDF could not be fetched, so verify). Decide later (answer 3). _Assumption meanwhile:_ v1 has no payments, so we only show the required Mapbox logo and "© Mapbox © OpenStreetMap" attribution on Mapbox posters; personal prints are fine.
- **New Mapbox token.** The owner will add a new public token to `.env.local` as `NEXT_PUBLIC_MAPBOX_TOKEN` (restricted to localhost + production domains). _Assumption meanwhile:_ the street background is OpenFreeMap, Mapbox styles show only for an accepted token, and the Mapbox path (screen and export) stays untested until the token is in.
- **No top-level LICENSE for the code.** The sample data states its own licenses, the repo does not. _Assumption meanwhile:_ none added.
- **`getNetwork` on `NetworkProvider`.** _Assumption meanwhile:_ it stays on `AppNetworkProvider`, where the editor calls it.
- **Labels too small on screen.** The map does not draw labels under 4.5 CSS px (`MIN_LABEL_PX`); the editor mirrors that number to say so and offer zoom. _Assumption meanwhile:_ keep the floor; if the map lowers it for the interactive preview, update `src/editor/canvas/PosterCanvas.tsx`.
