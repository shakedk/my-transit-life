// Snaps stop dots onto the lanes transit-braid drew. Braid moves each route sideways where routes
// share a street, so a stop's own position no longer sits on its lines. For each stop we take the
// nearest point on each serving route's *output* line (braid report §4: on parallel lanes the
// perpendicular foot is the same place along the street), order those lane points across the
// bundle, and center the marker between the outermost ones.

import type { LonLat } from '@/domain/geo';
import { fromLocal, nearestOnLine, toLocal, type Local, type Position } from './geo-math';

/** A braid output line: the route's id and its shifted coordinates. */
export interface LaneLine {
  id: string | number;
  coordinates: readonly Position[];
}

/** One route's point at a stop. */
export interface LanePoint {
  routeId: string;
  position: LonLat;
}

/** Where a stop's marker goes. */
export interface SnappedStop {
  stopId: string;
  /** The serving routes' lane points, ordered across the bundle (left to right of `tangent`). */
  lanes: LanePoint[];
  /** The marker's center: between the outermost lanes, or the stop's own position. */
  center: LonLat;
  /** Unit direction of the line at the stop (meters east, north); null off every line. */
  tangent: Local | null;
}

type Line = readonly Position[];

/** What snapping needs of a stop. */
export interface StopToSnap {
  id: string;
  position: LonLat;
  routeIds: readonly string[];
}

/**
 * Snaps every stop. `maxDistance` (meters) is how far a lane may be from the stop's position:
 * lanes move further at low zoom, so the caller scales it with meters per pixel. A stop whose
 * routes are not on the poster snaps to the nearest drawn line, or stays where it is.
 */
export function snapStops(
  lines: readonly LaneLine[],
  stops: readonly StopToSnap[],
  maxDistance: number,
): SnappedStop[] {
  const byId = new Map<string, Line>();
  for (const line of lines) byId.set(String(line.id), line.coordinates);
  return stops.map((stop) => snapStop(stop, byId, maxDistance));
}

function snapStop(
  stop: StopToSnap,
  lines: ReadonlyMap<string, Line>,
  maxDistance: number,
): SnappedStop {
  const hits: { routeId: string; position: LonLat; tangent: Local }[] = [];
  for (const routeId of new Set(stop.routeIds)) {
    const line = lines.get(routeId);
    if (!line) continue;
    const near = nearestOnLine(line, stop.position);
    if (near && near.distance <= maxDistance) {
      hits.push({ routeId, position: near.point, tangent: near.tangent });
    }
  }
  if (hits.length === 0) {
    // Not on its own routes (they were removed, or it was dragged away): the nearest line, if any.
    let best: { routeId: string; position: LonLat; tangent: Local; distance: number } | null = null;
    for (const [routeId, line] of lines) {
      const near = nearestOnLine(line, stop.position);
      if (near && near.distance <= maxDistance && (!best || near.distance < best.distance)) {
        best = { routeId, position: near.point, tangent: near.tangent, distance: near.distance };
      }
    }
    if (!best) return { stopId: stop.id, lanes: [], center: stop.position, tangent: null };
    hits.push(best);
  }
  const [first] = hits;
  if (!first) return { stopId: stop.id, lanes: [], center: stop.position, tangent: null };
  const tangent = first.tangent;
  if (hits.length === 1) {
    return {
      stopId: stop.id,
      lanes: [{ routeId: first.routeId, position: first.position }],
      center: first.position,
      tangent,
    };
  }
  // Order across the bundle: by the lane's distance along the left-hand normal.
  const normal: Local = [-tangent[1], tangent[0]];
  const ref = stop.position;
  const across = hits.map((hit) => {
    const local = toLocal(ref, hit.position);
    return { hit, local, side: local[0] * normal[0] + local[1] * normal[1] };
  });
  across.sort((a, b) => a.side - b.side);
  const lo = across[0]?.local ?? [0, 0];
  const hi = across.at(-1)?.local ?? [0, 0];
  return {
    stopId: stop.id,
    lanes: across.map(({ hit }) => ({ routeId: hit.routeId, position: hit.position })),
    center: fromLocal(ref, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]),
    tangent,
  };
}
