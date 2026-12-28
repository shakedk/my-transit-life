import "server-only";
import { posterSlug } from "../../features/posters/slug";
import { getDb } from "../db";
import type { CreatePosterInput, PosterPatchInput } from "./schemas";

const posters = () => getDb().collection("posters");

/** The ID of the poster for a layout and route, or null. */
export async function findPosterId(
  input: CreatePosterInput,
): Promise<string | null> {
  const slug = posterSlug(input.posterType, input.routeID);
  const existing = await posters().where("slug", "==", slug).limit(1).get();
  return existing.docs[0]?.id ?? null;
}

/** Creates the poster for a layout and route. Returns its ID. */
export async function createPoster(
  input: CreatePosterInput,
  ownerId: string,
): Promise<string> {
  const { id } = await posters().add({
    posterType: input.posterType,
    routeID: input.routeID,
    slug: posterSlug(input.posterType, input.routeID),
    ownerId,
    created: new Date().toISOString(),
  });
  return id;
}

export async function getPoster(
  id: string,
): Promise<Record<string, unknown> | null> {
  const doc = await posters().doc(id).get();
  return doc.exists ? (doc.data() ?? {}) : null;
}

/** Merges a partial update into a poster. Returns false if it doesn't exist. */
export async function updatePoster(
  id: string,
  patch: PosterPatchInput,
): Promise<boolean> {
  const ref = posters().doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.set(
    { ...patch, updated: new Date().toISOString() },
    { merge: true },
  );
  return true;
}

/** Deletes a poster. Returns false if it doesn't exist. */
export async function deletePoster(id: string): Promise<boolean> {
  const ref = posters().doc(id);
  if (!(await ref.get()).exists) return false;
  await ref.delete();
  return true;
}
