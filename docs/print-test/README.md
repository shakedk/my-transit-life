# Round 6a: A0 print test (WebGL vs. Leaflet)

Measured on 2026-12-28 with `/lab/print-test` (route tlv25, two overlapping patterns)
on a production build, Chrome with the Mac's GPU, device pixel ratio 2.
The A0 poster is laid out at 4960 × 7016 CSS px (841 × 1189 mm).

## Results

| Setup                                       | Canvas buffer                         | DPI at A0                     | Notes                                                    |
| ------------------------------------------- | ------------------------------------- | ----------------------------- | -------------------------------------------------------- |
| Leaflet (today)                             | SVG routes + @2x raster tiles         | routes: vector; basemap: ~300 |                                                          |
| deck.gl canvas **+** Mapbox canvas          | deck 4843 × 6850, Mapbox 9920 × 14032 | deck **146**, basemap 300     | Chrome halves the second huge canvas (GPU memory budget) |
| deck.gl **interleaved** in Mapbox's context | one canvas 9920 × 14032               | **300**                       | render ~1.1 s, PDF ~3.4 s, 9.5 MB                        |

- Turning off MSAA did not help the two-canvas setup; one canvas did.
- The GPU allows 16384 px per side, so 300 dpi fits. Chrome's software GL
  (SwiftShader, e.g. on a server without a GPU) allows 8192, about 247 dpi at A0.
- In development, React's double mount attaches the overlay twice ("WebGL context already
  attached"); production has no double mount. Round 6b must handle this.

## Images

- `overview-webgl.png`: the whole A0 poster, braided routes over the Mapbox style.
- `crop-webgl-300dpi.png` / `crop-leaflet-300dpi.png`: 300 × 220 CSS px at print resolution.

## Recommendation

Use deck.gl **interleaved** with Mapbox GL. 300 dpi is the top of the usual range for
large-format prints, which are viewed from a distance. Keep stop labels and other text as HTML
over the map, so they stay vector in the PDF. Print from a browser with a GPU.
