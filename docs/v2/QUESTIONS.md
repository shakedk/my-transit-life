# Questions for the owner

Each question has the assumption we took meanwhile, so nothing is blocked. Answered and obsolete questions moved to `DECISIONS.md` (Owner answers · 2026-12-09).

- **No top-level LICENSE for the code.** The sample data states its own licenses, the repo does not. _Assumption meanwhile:_ none added.
- **`getNetwork` on `NetworkProvider`.** _Assumption meanwhile:_ it stays on `AppNetworkProvider`, where the editor calls it.
- **Labels too small on screen.** The map does not draw labels under 4.5 CSS px (`MIN_LABEL_PX`); the editor mirrors that number to say so and offer zoom. _Assumption meanwhile:_ keep the floor; if the map lowers it for the interactive preview, update `src/editor/canvas/PosterCanvas.tsx`.
- **Geoapify free plan in production.** The pricing FAQ allows commercial use in production with attribution; the Terms say "with some limitations … please contact us". _Assumption meanwhile:_ the FAQ applies; we show "Powered by Geoapify · © OpenStreetMap contributors" with the results. Ask Geoapify before launch if in doubt.
- **Place-search filter on live data.** The result-type filter and the town rule (`category` town/village/hamlet) were built from the docs, not live answers (no key yet). _Assumption meanwhile:_ ask for 20 results with no `type`; after the key exists, try a few searches (Kreuzberg, Brooklyn, Tel Aviv) and switch to `type=locality` if streets crowd out places.
- **Shop: payment provider, print partner, products and prices, tax status.** See `SHOP.md`, "Questions for the owner". _Assumption meanwhile:_ PayPal, Printful, A4/A2/A1 matte posters; the code uses fake providers and stays off (`SHOP_ENABLED` unset).
- **Selling prints when a feed's license is unknown.** Some feeds give no commercial or derived-product answer and no open license id. _Assumption meanwhile:_ no sale for such posters (`saleProblem`); the poster can still be downloaded. Relax only on the owner's decision.
