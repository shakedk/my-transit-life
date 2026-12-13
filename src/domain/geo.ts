// Shared geometry and color primitives for the poster document and the network data.
// Pure zod schemas: no browser or server APIs, so both sides (and tests) can import them.

import { z } from 'zod';

/** Longitude, latitude in degrees (WGS 84), in GeoJSON order. zod rejects NaN and Infinity. */
export const lonLatSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export type LonLat = z.infer<typeof lonLatSchema>;

/** Most lines one route's geometry may have (Transitland returns one per shape/direction). */
export const MAX_LINES_PER_GEOMETRY = 32;
/** Most points one line may have. Real routes have a few thousand; simplify before storing. */
export const MAX_POINTS_PER_LINE = 20_000;

/** A GeoJSON MultiLineString: one or more lines, each with at least two points. */
export const multiLineStringSchema = z.object({
  type: z.literal('MultiLineString'),
  coordinates: z
    .array(z.array(lonLatSchema).min(2).max(MAX_POINTS_PER_LINE))
    .min(1)
    .max(MAX_LINES_PER_GEOMETRY),
});
export type MultiLineString = z.infer<typeof multiLineStringSchema>;

/** Number of points in a MultiLineString. */
export function countPoints(geometry: MultiLineString): number {
  let n = 0;
  for (const line of geometry.coordinates) n += line.length;
  return n;
}

/** A color as `#rrggbb` (either case). No names, no alpha: what every renderer accepts. */
export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Expected a color like #1a2b3c');
export type HexColor = z.infer<typeof hexColorSchema>;
