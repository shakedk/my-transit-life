// The Place step's search area. The poster's own map frame (the visible map area) is the area
// the step asks /api/area about. The step asks only when the user picks a place or presses
// "Search this area", never on every pan: each new area costs a call to Transitland.

import {
  formatBbox,
  MAX_AREA_LAT,
  MAX_AREA_SPAN_DEG,
  roundBboxOutward,
  type Bbox,
  type Place,
} from '@/domain/area';
import type { Poster, PosterView } from '@/domain/poster';
import { sameView, viewBounds } from '@/map/view';
import { mapBox } from '@/poster/fit';

/**
 * The largest span we send, in degrees. Under MAX_AREA_SPAN_DEG, because the server rounds the
 * box outward to its 0.01° grid and must still accept it.
 */
export const SEARCH_SPAN_DEG = MAX_AREA_SPAN_DEG - 0.03;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * The box to search for `bbox`: the same box, cut to SEARCH_SPAN_DEG each way around its center
 * and to the latitudes and longitudes /api/area accepts. A map zoomed far out then searches its
 * middle instead of failing.
 */
export function searchBbox([west, south, east, north]: Bbox): Bbox {
  const [w, e] = cutSpan(west, east, 180);
  const [s, n] = cutSpan(south, north, MAX_AREA_LAT);
  return [w, s, e, n];
}

/** One axis of searchBbox: clamped to ±`limit`, at most SEARCH_SPAN_DEG long, never empty. */
function cutSpan(low: number, high: number, limit: number): [number, number] {
  let a = clamp(low, -limit, limit);
  let b = clamp(high, -limit, limit);
  if (b - a > SEARCH_SPAN_DEG) {
    const mid = (a + b) / 2;
    a = mid - SEARCH_SPAN_DEG / 2;
    b = mid + SEARCH_SPAN_DEG / 2;
  }
  if (b <= a) b = a + 0.01;
  return [a, b];
}

/** The area the poster's map frame shows now, ready to search. */
export function posterArea(poster: Poster): Bbox {
  return searchBbox(viewBounds(poster.view, mapBox(poster)));
}

/** True when two boxes fall in the same 0.01° grid cells (one request answers both). */
export function sameArea(a: Bbox, b: Bbox): boolean {
  return formatBbox(roundBboxOutward(a)) === formatBbox(roundBboxOutward(b));
}

/**
 * The Place step's state for one poster: the place picked (if any), the box last searched (null:
 * nothing searched yet), and the map view at that time (or when the step opened).
 */
export interface SearchArea {
  posterId: string;
  place: PlaceName | null;
  bbox: Bbox | null;
  view: PosterView;
}

/** What the editor keeps of a picked place: its name and its detail line. */
export type PlaceName = Pick<Place, 'name' | 'detail'>;

/**
 * Whether to offer "Search this area": the user moved the map since the last search (or since
 * the step opened, when nothing was searched yet).
 */
export function areaMoved(area: SearchArea | null, view: PosterView): boolean {
  return area !== null && !sameView(area.view, view);
}

/** "Kreuzberg, Berlin" for Kreuzberg ("Neighbourhood · Berlin, Germany"); "Berlin, Germany". */
export function placeLabel(place: PlaceName): string {
  const where = place.detail.split(' · ').slice(1).join(' · ');
  const first = where.split(',')[0]?.trim() ?? '';
  if (!first || first.toLocaleLowerCase() === place.name.toLocaleLowerCase()) {
    return place.name;
  }
  return `${place.name}, ${first}`;
}
