import { findPosterLayout } from "./layouts/names";
import { readPosterDoc } from "./model";

export type MigrationResult =
  | { action: "skip"; reason: string }
  | { action: "write"; doc: Record<string, unknown>; changes: string[] };

/**
 * Plans the move of one stored poster to the current shape:
 * `layout`/`routeId` names, an `elements` map, flat pattern values, clean
 * stops, an owner, and no stray fields. Keeps `slug` (old links use it),
 * `created` and `updated`. Pure: it reads and returns data only.
 */
export function planPosterMigration(
  id: string,
  raw: Record<string, unknown>,
  ownerId: string,
): MigrationResult {
  const poster = readPosterDoc(id, raw);
  const layout = poster.layout ? findPosterLayout(poster.layout) : undefined;
  if (!poster.layout || !poster.routeId) {
    return { action: "skip", reason: "no layout or route" };
  }
  if (!layout) {
    // Layouts from other branches (e.g. PosterOct7): leave the poster as is.
    return { action: "skip", reason: `unknown layout ${poster.layout}` };
  }
  const doc: Record<string, unknown> = {
    layout,
    routeId: poster.routeId,
    ownerId: poster.ownerId ?? ownerId,
    stops: poster.stops,
    patterns: poster.patterns,
    elements: poster.elements,
  };
  for (const field of ["slug", "created", "updated"] as const) {
    if (typeof raw[field] === "string") doc[field] = raw[field];
  }

  const changes: string[] = [];
  if (!raw.ownerId) changes.push("set owner");
  if (raw.posterType !== undefined || raw.routeID !== undefined) {
    changes.push("rename posterType/routeID");
  }
  if (Object.keys(raw).some((k) => k.startsWith("element_"))) {
    changes.push("move element_* to elements");
  }
  const kept = new Set([...Object.keys(doc), "posterType", "routeID"]);
  const stray = Object.keys(raw).filter(
    (k) => !kept.has(k) && !k.startsWith("element_"),
  );
  if (stray.length > 0) changes.push("drop stray fields");
  if (JSON.stringify(raw.patterns ?? {}) !== JSON.stringify(poster.patterns)) {
    changes.push("fix pattern values");
  }
  if (JSON.stringify(raw.stops ?? {}) !== JSON.stringify(poster.stops)) {
    changes.push("clean stops");
  }
  return { action: "write", doc, changes };
}
