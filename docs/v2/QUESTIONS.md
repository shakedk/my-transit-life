# Questions for the owner

Each question has the assumption we took meanwhile, so nothing is blocked. Answered and obsolete questions moved to `DECISIONS.md` (Owner answers · 2026-12-09).

- **No top-level LICENSE for the code.** The sample data states its own licenses, the repo does not. _Assumption meanwhile:_ none added.
- **`getNetwork` on `NetworkProvider`.** _Assumption meanwhile:_ it stays on `AppNetworkProvider`, where the editor calls it.
- **Labels too small on screen.** The map does not draw labels under 4.5 CSS px (`MIN_LABEL_PX`); the editor mirrors that number to say so and offer zoom. _Assumption meanwhile:_ keep the floor; if the map lowers it for the interactive preview, update `src/editor/canvas/PosterCanvas.tsx`.
