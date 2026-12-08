import { describe, expect, it } from 'vitest';
import { ATLAS_SIZES, sdfTextSettings } from './label-text';

describe('sdfTextSettings', () => {
  it('rasterizes glyphs at about twice the drawn size, in a few cached steps', () => {
    // 11 CSS px on a 2× screen: 22 device px, a 48-px atlas.
    expect(sdfTextSettings(11, 2).fontSettings.fontSize).toBe(48);
    expect(sdfTextSettings(11, 1).fontSettings.fontSize).toBe(32);
    // Export: a high pixel ratio gets the biggest atlas, never more.
    expect(sdfTextSettings(11, 8).fontSettings.fontSize).toBe(128);
    for (const [size, ratio] of [
      [4, 1],
      [9, 2],
      [30, 3],
    ] as const) {
      expect(ATLAS_SIZES).toContain(sdfTextSettings(size, ratio).fontSettings.fontSize);
    }
  });

  it('smooths about one device pixel: less in SDF units when the text is drawn bigger', () => {
    const screen = sdfTextSettings(11, 2).fontSettings.smoothing;
    const big = sdfTextSettings(60, 2).fontSettings.smoothing;
    expect(big).toBeLessThan(screen);
    expect(screen).toBeGreaterThan(0.05);
    expect(screen).toBeLessThanOrEqual(0.25);
  });

  it('keeps the halo inside what the distance field can hold, and the glyphs room for it', () => {
    for (const [size, ratio] of [
      [6, 1],
      [11, 2],
      [40, 4],
    ] as const) {
      const { fontSettings, outlineWidth } = sdfTextSettings(size, ratio);
      expect(outlineWidth).toBeGreaterThan(0);
      expect(outlineWidth).toBeLessThan(fontSettings.radius);
      expect(fontSettings.buffer).toBeGreaterThan(fontSettings.radius);
      expect(fontSettings.sdf).toBe(true);
    }
  });

  it('copes with odd input', () => {
    for (const [size, ratio] of [
      [0, 0],
      [-5, 2],
      [Number.NaN, 1],
    ] as const) {
      const { fontSettings, outlineWidth } = sdfTextSettings(size, ratio);
      expect(Number.isFinite(fontSettings.smoothing)).toBe(true);
      expect(Number.isFinite(outlineWidth)).toBe(true);
    }
  });
});
