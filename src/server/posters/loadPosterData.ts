import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { PosterLayout } from "../../features/posters/layouts/names";
import type {
  RouteData,
  RouteDesignConfig,
} from "../../features/posters/types";

/** Only these characters may reach a file path. */
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export const isSafeId = (id: string) => SAFE_ID.test(id);

const publicDir = (...parts: string[]) =>
  path.join(process.cwd(), "public", ...parts);

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Route geometry and stops. A route ID can name a variation after a dash
 * ("berlin100-AlexanderPlatz"); all variations share the base route's data.
 */
export async function loadRouteData(
  routeID: string,
): Promise<RouteData | null> {
  if (!isSafeId(routeID)) return null;
  const baseRouteID = routeID.split("-")[0] ?? routeID;
  return readJson<RouteData>(publicDir("data", `${baseRouteID}.json`));
}

/** The design settings of one route in one layout. */
export async function loadDesignConfig(
  layout: PosterLayout,
  routeID: string,
): Promise<RouteDesignConfig | null> {
  if (!isSafeId(routeID)) return null;
  return readJson<RouteDesignConfig>(
    publicDir("designConfig", layout, `${routeID}.json`),
  );
}

/** The IDs of all routes that have data. */
export async function listRouteIDs(): Promise<string[]> {
  const entries = await readdir(publicDir("data"), { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name.replace(/\.json$/, ""));
}
