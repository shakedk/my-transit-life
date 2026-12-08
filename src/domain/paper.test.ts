import { describe, expect, it } from 'vitest';
import { paperMm, paperPixels, POSTER_WIDTH_UNITS, posterUnits, zoomAtWidth } from './paper';

describe('paper sizes', () => {
  it('swap width and height for landscape', () => {
    expect(paperMm('A4', 'portrait')).toEqual({ width: 210, height: 297 });
    expect(paperMm('A4', 'landscape')).toEqual({ width: 297, height: 210 });
  });

  it('keep the poster POSTER_WIDTH_UNITS wide at every size', () => {
    const a4 = posterUnits('A4', 'portrait');
    const a0 = posterUnits('A0', 'portrait');
    expect(a4.width).toBe(POSTER_WIDTH_UNITS);
    expect(a0.width).toBe(POSTER_WIDTH_UNITS);
    expect(a0.height).toBeCloseTo(a4.height, 0);
  });

  it('give pixels at a print resolution', () => {
    expect(paperPixels('A4', 'portrait', 300)).toEqual({ width: 2480, height: 3508 });
    expect(paperPixels('A0', 'portrait', 300)).toEqual({ width: 9933, height: 14043 });
  });

  it('scale the zoom with the drawn width', () => {
    expect(zoomAtWidth(11, POSTER_WIDTH_UNITS)).toBe(11);
    expect(zoomAtWidth(11, POSTER_WIDTH_UNITS * 2)).toBe(12);
    expect(zoomAtWidth(11, POSTER_WIDTH_UNITS / 4)).toBe(9);
  });
});
