// How stop labels are rasterized: deck.gl's TextLayer draws glyphs from a signed-distance-field
// (SDF) atlas. The atlas glyphs must be close to the size they are drawn at: WebGL samples the
// atlas without mipmaps, so a big atlas drawn small (80 px glyphs at 10 device px) loses thin
// strokes and looks crunchy and unevenly spaced, while a small atlas drawn big turns soft. So the
// atlas size follows the drawn size (in a few steps, so the cache stays small), and the edge
// smoothing and the halo are set in the atlas's own units for the size they end up at.
// Pure: the layer passes the label size and the canvas's pixel ratio in, so the screen and the
// export (a higher pixel ratio) each get settings that suit them.

/** Atlas glyph sizes we use (each is a separate cached atlas). */
export const ATLAS_SIZES = [32, 48, 64, 96, 128] as const;

/** deck.gl TextLayer `fontSettings` plus the outline width it takes beside them. */
export interface SdfTextSettings {
  fontSettings: {
    sdf: true;
    fontSize: number;
    buffer: number;
    radius: number;
    cutoff: number;
    smoothing: number;
  };
  /** TextLayer `outlineWidth`: the halo, in atlas pixels (deck divides it by the radius). */
  outlineWidth: number;
}

/** tiny-sdf's cutoff, so a glyph's edge is at 0.75 (deck's fixed SDF buffer). */
const CUTOFF = 0.25;
const EDGE = 1 - CUTOFF;

/**
 * SDF settings for labels `size` CSS pixels tall on a canvas with `pixelRatio` device pixels per
 * CSS pixel, with a halo `halo` × the text size wide.
 */
export function sdfTextSettings(size: number, pixelRatio: number, halo = 0.14): SdfTextSettings {
  const css = Number.isFinite(size) ? size : 0;
  const ratio = Number.isFinite(pixelRatio) ? Math.max(0.5, pixelRatio) : 1;
  const device = Math.max(1, css * ratio);
  // About two atlas pixels per drawn pixel: enough detail, and only a mild minification.
  const fontSize = ATLAS_SIZES.find((s) => s >= device * 2) ?? ATLAS_SIZES.at(-1) ?? 128;
  const radius = Math.ceil(fontSize * 0.3);
  const atlasPerDevice = fontSize / device;
  // The SDF value changes by 1/radius per atlas pixel: smooth the edge over about one device
  // pixel, never more than a few (big export text stays sharp).
  const smoothing = Math.min(0.25, Math.max(0.015, (0.6 * atlasPerDevice) / radius));
  // deck draws the halo out to EDGE × (outlineWidth / radius) in SDF units, which is
  // EDGE × outlineWidth atlas pixels; keep it inside what the field can represent.
  const haloAtlas = halo * device * atlasPerDevice;
  const outlineWidth = Math.min(haloAtlas / EDGE, radius * (1 - (smoothing * 1.5) / EDGE));
  return {
    fontSettings: {
      sdf: true,
      fontSize,
      buffer: radius + 2,
      radius,
      cutoff: CUTOFF,
      smoothing,
    },
    outlineWidth: Math.max(0, outlineWidth),
  };
}
