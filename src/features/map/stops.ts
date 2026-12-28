import type { StopDataFromDB } from "../posters/types";
import type { RouteStop } from "./types";

/**
 * Which stops the poster shows, as the Leaflet map decided it: stops the
 * poster saved as shown (and, when the design lists stops, only those), plus
 * the design's stops that the poster did not explicitly hide.
 */
export function displayedStopIds(
  stops: RouteStop[],
  stopDataFromDB: StopDataFromDB = {},
  configIds?: string[],
): Set<string> {
  const shown = new Set<string>();
  for (const [stopId, data] of Object.entries(stopDataFromDB)) {
    if (data?.toDisplay && (!configIds || configIds.includes(stopId))) {
      shown.add(stopId);
    }
  }
  for (const stopId of configIds ?? []) {
    const exists = stops.some((stop) => stop.stop_id === stopId);
    if (exists && stopDataFromDB[stopId]?.toDisplay !== false) {
      shown.add(stopId);
    }
  }
  return shown;
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && !Number.isNaN(value);

/** A saved position, or the stop's own position. Null if neither is valid. */
export function stopPosition(
  stop: RouteStop,
  saved: Record<string, unknown> | undefined,
  kind: "marker" | "label",
): [number, number] | null {
  const lat = saved?.[`${kind}_lat`] ?? stop.stop_lat;
  const lon = saved?.[`${kind}_lon`] ?? stop.stop_lon;
  return isNumber(lat) && isNumber(lon) ? [lon, lat] : null;
}
