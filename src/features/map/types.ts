import type { PatternSelection } from "../posters/patterns";
import type { StopDataFromDB } from "../posters/types";

/** A stop from the route data (GTFS field names). */
export interface RouteStop {
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
}

/** A route pattern (one variant of the route) as GeoJSON. */
export interface RoutePattern {
  type?: string;
  properties: { route_id: string; route_long_name?: string };
  geometry: { coordinates: [number, number][] };
}

/** What a poster layout passes to the map. Same for both map engines. */
export interface PosterMapProps {
  multiPolyLine?: [number, number][][];
  patterns?: RoutePattern[];
  stops: RouteStop[];
  backgroundColor?: string;
  mapOpacity?: number;
  tileLayerName?: string;
  pathColor?: string;
  pathWeight?: number;
  /** Leaflet zoom level (256 px tiles). */
  mapZoom?: number;
  font?: string;
  showGeoLayer?: boolean;
  smoothFactor?: number;
  showMarkers?: boolean;
  isInEditMode?: boolean;
  stopFontSize?: number;
  stopFontColor?: string;
  stopFont?: string;
  stopIDsToDisplayFromConfig?: string[];
  stopColor?: string;
  stopCircleSize?: number;
  stopBackgroundColor?: string;
  isSingleDot?: boolean;
  isSimpleDot?: boolean;
  isPrintMode?: boolean;
  stopDataFromDB?: StopDataFromDB;
  posterID?: string;
  displsyedPatternsFromDB?: PatternSelection;
  routeOverlayPatternNumber?: number;
  routeOverlayPatternColor?: string;
  showStopLabels?: boolean;
}
