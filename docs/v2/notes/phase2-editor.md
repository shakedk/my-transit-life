# Phase 2 · C editor: notes

Agent C built the editor UI (`src/editor/`), the home page (`src/app/page.tsx`) and the built-in
stickers (`public/stickers/`). This page lists what was decided without the owner, and what to ask
the owner. The orchestrator copies what it wants into `DECISIONS.md` and `QUESTIONS.md`.

## Decisions

One line each: the decision, then why.

- **Network data goes through one adapter, `src/editor/data/network-data.tsx`.** It uses A's
  `getNetworkProvider()`, `toPosterRoute()`, `toPosterStops()` and the `AsyncState` type, and has
  its own `useNetworkSearch` / `useNetworkRoutes` with the same signatures as A's hooks. Why: the
  provider comes from React context (default `getNetworkProvider()`), so Chromium tests can run the
  whole editor on a fixture provider; wiring to A's final code is one file.
- **The search box is debounced in the editor (250 ms).** Why: the task asks for it; if A's hook
  debounces too, drop one of them at merge.
- **A hidden stop is `dot.shape: 'none'` with its label off; showing it resets `dot` to `null`.**
  Why: `PosterStop` has no visibility flag, and keeping hidden stops in the document lets them come
  back without the network (offline, imported posters).
- **Interchanges are merged across routes:** a new route's stop joins an existing stop with the
  same key, or the same name within 250 m. Why: one station with both route ids is what
  transit-braid needs to draw a station across lanes, and "interchanges only" needs it.
- **A route's stop order is computed, not stored:** stops are projected onto the route's longest
  line. Why: after merging, the document order no longer follows each route.
- **Flip without a schema field:** a built-in sticker swaps to its mirrored file
  (`<id>-flipped.svg`, shipped next to each sticker); an upload is redrawn mirrored into a new
  asset. Why: `Sticker` has no flip field and `src/domain` is P1's; renderers need nothing new.
  If `flipX` is added later, only `src/editor/stickers/flip.ts` changes.
- **Uploads are checked from the header before decoding** (PNG IHDR, JPEG SOF, WebP VP8/VP8L/VP8X):
  magic bytes, 5 MB, 4,096 px a side; then decoded, scaled to at most 2,048 px, and re-encoded as
  PNG (WebP 0.9 when the PNG would pass 5 MB). Why: a small file can claim gigapixels (a
  decompression bomb); we store only pixels we encoded.
- **Importing never overwrites:** an imported file becomes a new poster with a new id; its images
  are cleaned like fresh uploads and stored under new asset ids; stickers whose image is missing or
  bad are dropped with a warning. Files over 50 MB are refused before reading. Why: a file can't
  replace someone's saved work or another poster's images.
- **IndexedDB layout:** three idb-keyval databases, `transit-life-posters`, `-assets`, `-prefs`.
  A poster record is the document itself; reads go through `parsePoster()` (versions, caps);
  `savePoster()` checks first, so a broken document never replaces a good copy. Why: idb-keyval
  has one store per database; the schema already versions the document.
- **Autosave** runs 700 ms after the last change and right away on `pagehide` /
  `visibilitychange`, one save at a time. A new poster is saved only after its first edit. Why: no
  empty posters in "My posters" from just visiting the editor.
- **Which poster `/editor` opens:** `/editor?id=…` a saved poster, `/editor?new=1` a new one,
  plain `/editor` the poster this tab was editing (sessionStorage), else a new one; the address bar
  is then tidied to `/editor`. Why: a reload keeps the work, a new tab starts fresh, and the smoke
  test expects the URL to end in `/editor`.
- **Unused uploaded images are deleted when the home page loads,** after a 24-hour grace period.
  Why: undo and unsaved editors may still need a just-removed image.
- **Undo history:** 100 steps; edits with the same coalesce key within 1 s of the previous one
  merge (typing, sliders, color pickers, arrow nudges, map pans and drags); a slider release ends
  the run. Selection and save status live in the store but never in the history.
- **A map reporting its current view changes nothing** (`setView` returns the same poster). Why:
  maps often report their view on mount; that must not make an undo step or "unsaved changes".
- **Keyboard:** ⌘/Ctrl+Z, ⌘/Ctrl+Shift+Z or Ctrl+Y, Delete/Backspace, arrows (Shift ×10),
  Escape. Nothing fires in text fields (their own undo works), and arrows leave radios, sliders
  and listboxes alone. Delete removes a sticker or route and hides a stop or label (all undoable).
- **Selecting a stop in the list selects its label;** the properties panel has an "Arrow keys
  move: the label / the stop" switch. Why: labels are what people adjust; moving a station off
  its line should be deliberate.
- **Picking a network** names an untitled poster after it, and fills empty text: the city from
  `place` as the title ("Berlin, Germany" → "Berlin"), the network as the subtitle.
- **Route colors:** the feed's color, else the first unused color of the "Vivid" set. Presets:
  six poster palettes (each with a matching plain map color), four route color sets, and
  "Network colors" when the network's route list is loaded.
- **Fitting the map** uses Web Mercator with 512 px tiles and a rough map share per layout
  (`MAP_SHARE` in `actions.ts`). Why: the editor may not import `src/poster/layouts.ts`; it only
  frames the routes once, when the first route is added, and on "Fit map".
- **Home thumbnails are a small SVG of the routes,** not `PosterView`. Why: one WebGL context per
  card would hit the browser's context limit.
- **Export** opens a placeholder dialog (`src/editor/ExportDialog.tsx`, `PRINT_EXPORT_READY`)
  that offers the poster file meanwhile. Phase 3 replaces its body.
- **Styling:** CSS Modules with tokens on a `.theme` class (`src/editor/ui/theme.module.css`),
  because `globals.css` is P1's. The accent is the app's `--color-accent`; text colors keep at
  least 4.5:1 contrast. Card radios cover their card (opacity 0), so the input is the real click
  target and keyboard focus shows on the card.
- **No new dependencies.**

## Questions with assumptions

- **Stop visibility in the schema.** Should `PosterStop` get `visible: boolean` (default true)?
  _Assumption meanwhile:_ hidden = `dot.shape: 'none'` and `label.visible: false`. Agent B should
  draw neither for such a stop, and probably no braid station bar either.
- **Sticker flip in the schema.** Should `Sticker` get `flipX: boolean` (default false)?
  _Assumption meanwhile:_ mirrored images (see Decisions).
- **PosterView props for the editor.** `PosterView` has no prop for uploaded sticker images or
  for the selection. _Assumption meanwhile:_ B adds `stickerImages?: Readonly<Record<string,
  { url: string; width: number; height: number }>>` (keyed by asset id, `blob:` URLs from
  `useStickerImages`) and `selection?: PosterSelection | null`; the editor passes them once they
  exist (see `src/editor/canvas/PosterCanvas.tsx`).
- **Hidden stops count toward the 1,000-stop cap.** Fine for v1? _Assumption meanwhile:_ yes.
- **Vitest browser runs and `process.env`.** Next's `<Link>` and `mapboxToken()` read
  `process.env`, which Vite doesn't define in browser tests; `Editor.browser.test.tsx` shims it.
  Should `vitest.config.ts` define `process.env` (and list `idb-keyval`, `next/link`, `zustand`,
  `react`, `vitest-browser-react` in `optimizeDeps.include`, to avoid Vite's reload on a cold
  cache)? _Assumption meanwhile:_ the shim in the test file; first cold run may reload once.
