import { toRgba } from "./basemap";
import type { RoutePattern } from "./types";

type Rgba = [number, number, number, number];

/** One line to draw: [lng, lat] points, a color, and a width in pixels. */
export interface RoutePath {
  id: string;
  path: [number, number][];
  color: Rgba;
  width: number;
}

const SNOW: Rgba = [255, 250, 250, 255];

/**
 * The route lines, like the Leaflet map drew them: a white casing
 * (pathWeight + 10 px) under each line (pathWeight px, default 10), and an
 * optional thinner overlay of one segment.
 */
export function buildRoutePaths({
  multiPolyLine,
  patterns,
  pathColor,
  pathWeight,
  routeOverlayPatternNumber,
  routeOverlayPatternColor,
}: {
  multiPolyLine?: [number, number][][];
  patterns?: RoutePattern[];
  pathColor?: string;
  pathWeight?: number;
  routeOverlayPatternNumber?: number;
  routeOverlayPatternColor?: string;
}): { casings: RoutePath[]; lines: RoutePath[] } {
  const width = pathWeight || 10;
  const casingWidth = pathWeight ? pathWeight + 10 : 10;
  const color = toRgba(pathColor);
  const segments: { id: string; path: [number, number][] }[] = patterns
    ? patterns.map((p) => ({
        id: p.properties.route_id,
        path: p.geometry.coordinates,
      }))
    : (multiPolyLine ?? []).map((path, i) => ({ id: `segment-${i}`, path }));

  const casings = segments.map((s) => ({
    ...s,
    id: `${s.id}-casing`,
    color: SNOW,
    width: casingWidth,
  }));
  const lines: RoutePath[] = segments.map((s) => ({ ...s, color, width }));

  const overlay =
    !patterns && routeOverlayPatternNumber
      ? multiPolyLine?.[routeOverlayPatternNumber]
      : undefined;
  if (overlay) {
    lines.push({
      id: "overlay",
      path: overlay,
      color: toRgba(routeOverlayPatternColor),
      width: pathWeight ? pathWeight * 0.7 : 10,
    });
  }
  return { casings, lines };
}

/** The [[west, south], [east, north]] box around every point. */
export function boundsOf(
  paths: [number, number][][],
): [[number, number], [number, number]] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const path of paths) {
    for (const [lng, lat] of path) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  return [
    [west, south],
    [east, north],
  ];
}

/** A GeoJSON line per route, the input of transit-braid's sideBySide(). */
export interface BraidRoutes {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    id: string;
    properties: null;
    geometry: { type: "LineString"; coordinates: [number, number][] };
  }[];
}

/**
 * The patterns to draw. When the poster saved a selection, only patterns
 * marked shown; otherwise all of them.
 */
export function patternsToRoutes(
  patterns: RoutePattern[],
  selection: Record<string, { toDisplay: boolean }> = {},
): BraidRoutes {
  const hasSelection = Object.keys(selection).length > 0;
  return {
    type: "FeatureCollection",
    features: patterns
      .filter(
        (p) => !hasSelection || selection[p.properties.route_id]?.toDisplay,
      )
      .map((p) => ({
        type: "Feature",
        id: p.properties.route_id,
        properties: null,
        geometry: { type: "LineString", coordinates: p.geometry.coordinates },
      })),
  };
}

/** Space between side-by-side lanes: room for the white casing to show. */
export const laneSpacing = (width: number) =>
  Math.max(2, Math.round(width / 4));

/** Casing and line paths for braided lanes, in one color. */
export function braidedPaths(
  lanes: { id: string | number; geometry: { coordinates: number[][] } }[],
  { pathColor, pathWeight }: { pathColor?: string; pathWeight?: number },
): { casings: RoutePath[]; lines: RoutePath[] } {
  const width = pathWeight || 10;
  const casingWidth = pathWeight ? pathWeight + 10 : 10;
  const color = toRgba(pathColor);
  const paths = lanes.map((lane) => ({
    id: String(lane.id),
    path: lane.geometry.coordinates as [number, number][],
  }));
  return {
    casings: paths.map((p) => ({
      ...p,
      id: `${p.id}-casing`,
      color: SNOW,
      width: casingWidth,
    })),
    lines: paths.map((p) => ({ ...p, color, width })),
  };
}
