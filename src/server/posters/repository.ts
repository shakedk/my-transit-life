import "server-only";
import { posterSlug } from "../../features/posters/slug";
import { getDb } from "../db";
import type { CreatePosterInput, PosterPatchInput } from "./schemas";

const posters = () => getDb().collection("posters");

/** Finds the poster for a layout and route, or creates it. Returns its ID. */
export async function findOrCreatePoster(
  input: CreatePosterInput,
): Promise<{ id: string; created: boolean }> {
  const slug = posterSlug(input.posterType, input.routeID);
  const existing = await posters().where("slug", "==", slug).limit(1).get();
  const first = existing.docs[0];
  if (first) return { id: first.id, created: false };
  const { id } = await posters().add({
    posterType: input.posterType,
    routeID: input.routeID,
    slug,
    created: new Date().toISOString(),
  });
  return { id, created: true };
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
