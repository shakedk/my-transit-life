// The lanes the screen drew, handed to the print export so the file has exactly the lanes the
// editor shows (owner's answer 15).
//
// Why: the screen's BraidLayer keeps one transit-braid session for as long as it is on the map,
// and a session remembers its earlier calls, so lanes keep their order as routes come and go. An
// export starting its own braid call orders the lanes from scratch, which can differ after such
// edits. So the export reuses the screen's lines instead of asking braid again.
//
// Why that is exact: lines come back in lon/lat, and widths and zoom both follow the poster's
// width (plan.ts: `px × 2^-zoom` is the same at every size), so the screen's lines are the print's
// lines in meters, provided they were made for the same routes at the document's scale. lanesFor()
// checks both and otherwise returns null, and the export computes its own.

import type { LineCollection, RoutesInput } from 'transit-braid';

export interface LaneSnapshot {
  /** The braid input the lines were made from (one LineString per route, in order). */
  routes: RoutesInput;
  /** braid's lines for them: one per route, with the route's id. */
  lines: LineCollection;
  /** The zoom braid was called at. */
  zoom: number;
  /** Line width and gap braid was called with, in pixels. */
  lineWidth: number;
  spacing: number;
}

/** Pixels at zoom 0: the same number for the same meters, whatever the drawing's size. */
const atZoom0 = (px: number, zoom: number): number => px / 2 ** zoom;

function close(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b), 1e-12);
}

/** True when two braid inputs have the same routes (ids, in order) along the same points. */
export function sameRoutes(a: RoutesInput, b: RoutesInput): boolean {
  if (a === b) return true;
  if (a.features.length !== b.features.length) return false;
  return a.features.every((fa, i) => {
    const fb = b.features[i];
    if (!fb || fa.id !== fb.id) return false;
    const ca = fa.geometry.coordinates;
    const cb = fb.geometry.coordinates;
    if (ca === cb) return true;
    if (ca.length !== cb.length) return false;
    return ca.every((p, j) => {
      const q = cb[j];
      return q !== undefined && p[0] === q[0] && p[1] === q[1];
    });
  });
}

/**
 * The snapshot's lines when they were made for `routes` at the same scale as a drawing at `zoom`
 * with these pixel widths (see the top of the file); null when they were not (compute anew).
 */
export function lanesFor(
  snapshot: LaneSnapshot | null | undefined,
  routes: RoutesInput,
  zoom: number,
  lineWidth: number,
  spacing: number,
): LineCollection | null {
  if (!snapshot) return null;
  if (!close(atZoom0(snapshot.lineWidth, snapshot.zoom), atZoom0(lineWidth, zoom))) return null;
  if (!close(atZoom0(snapshot.spacing, snapshot.zoom), atZoom0(spacing, zoom))) return null;
  if (!sameRoutes(snapshot.routes, routes)) return null;
  // One line per route, with the routes' ids in order (braid's promise; checked, not trusted).
  const { features } = snapshot.lines;
  if (features.length !== routes.features.length) return null;
  if (features.some((f, i) => f.id !== routes.features[i]?.id)) return null;
  return snapshot.lines;
}
