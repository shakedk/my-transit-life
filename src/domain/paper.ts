// Paper sizes and the poster's coordinate system.
//
// Poster units: everything placed on the poster (label offsets, dot sizes, line widths, text
// sizes) is in poster units, where the poster is always POSTER_WIDTH_UNITS wide whatever its
// paper size. The editor shows the poster scaled to fit; an export at 300 dpi scales the same
// numbers up. So an A4 and an A0 poster with the same document look the same, only bigger.
// The map view's zoom (PosterView.zoom) is the map zoom when the poster is drawn exactly
// POSTER_WIDTH_UNITS CSS pixels wide; at another width w, the renderer uses
// zoom + log2(w / POSTER_WIDTH_UNITS), so the same area shows at every size.

import { z } from 'zod';

export const PAPER_SIZES = ['A4', 'A3', 'A2', 'A1', 'A0'] as const;
export const paperSizeSchema = z.enum(PAPER_SIZES);
export type PaperSize = z.infer<typeof paperSizeSchema>;

export const ORIENTATIONS = ['portrait', 'landscape'] as const;
export const orientationSchema = z.enum(ORIENTATIONS);
export type Orientation = z.infer<typeof orientationSchema>;

/** ISO 216 sizes in millimetres, portrait (width, height). */
export const PAPER_MM: Readonly<Record<PaperSize, { width: number; height: number }>> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  A2: { width: 420, height: 594 },
  A1: { width: 594, height: 841 },
  A0: { width: 841, height: 1189 },
};

/** The poster's width in poster units, at every paper size. */
export const POSTER_WIDTH_UNITS = 1000;

/** Width and height in millimetres for a paper size and orientation. */
export function paperMm(
  size: PaperSize,
  orientation: Orientation,
): { width: number; height: number } {
  const { width, height } = PAPER_MM[size];
  return orientation === 'portrait' ? { width, height } : { width: height, height: width };
}

/** The poster's size in poster units: always POSTER_WIDTH_UNITS wide, height by aspect ratio. */
export function posterUnits(
  size: PaperSize,
  orientation: Orientation,
): { width: number; height: number } {
  const mm = paperMm(size, orientation);
  return { width: POSTER_WIDTH_UNITS, height: (POSTER_WIDTH_UNITS * mm.height) / mm.width };
}

/** The poster's size in device pixels when printed at `dpi` dots per inch (rounded). */
export function paperPixels(
  size: PaperSize,
  orientation: Orientation,
  dpi: number,
): { width: number; height: number } {
  const mm = paperMm(size, orientation);
  return {
    width: Math.round((mm.width / 25.4) * dpi),
    height: Math.round((mm.height / 25.4) * dpi),
  };
}

/** The map zoom to use when the poster is drawn `widthPx` CSS pixels wide (see the top). */
export function zoomAtWidth(zoom: number, widthPx: number): number {
  return zoom + Math.log2(widthPx / POSTER_WIDTH_UNITS);
}
