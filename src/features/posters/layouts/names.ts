/** The poster layouts. Each has a folder in `public/designConfig`. */
export const POSTER_LAYOUTS = [
  "posterBigFrameNoLogo",
  "posterFullMapLogo",
  "posterGeoLogo",
  "posterGeoLogoA0",
  "posterGeoLogoHorizontal",
  "posterGeoNoLogo",
] as const;

export type PosterLayout = (typeof POSTER_LAYOUTS)[number];

/**
 * Finds a layout by name, ignoring case ("PosterGeoLogo" -> "posterGeoLogo").
 * Some old posters store the name without "poster" ("GeoLogoA0").
 */
export function findPosterLayout(name: string): PosterLayout | undefined {
  const wanted = name.toLowerCase();
  return POSTER_LAYOUTS.find(
    (layout) =>
      layout.toLowerCase() === wanted ||
      layout.toLowerCase() === `poster${wanted}`,
  );
}
