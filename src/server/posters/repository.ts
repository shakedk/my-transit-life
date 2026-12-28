import "server-only";
import { type Poster, readPosterDoc } from "../../features/posters/model";
import { posterSlug } from "../../features/posters/slug";
import { getDb } from "../db";
import { HttpError } from "../http";
import type { CreatePosterInput, PosterPatch } from "./schemas";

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

export async function getPoster(id: string): Promise<Poster | null> {
  const doc = await posters().doc(id).get();
  return doc.exists ? readPosterDoc(id, doc.data()) : null;
}

/**
 * Loads a poster for a change by `uid`. Throws 404 if it doesn't exist and
 * 403 if `uid` doesn't own it (posters without an owner can't be changed).
 */
async function ownedPosterRef(id: string, uid: string) {
  const ref = posters().doc(id);
  const doc = await ref.get();
  if (!doc.exists) throw new HttpError(404, "poster not found");
  if (doc.get("ownerId") !== uid) {
    throw new HttpError(403, "only the poster's owner can change it");
  }
  return ref;
}

/** Merges a partial update into a poster the user owns. */
export async function updatePoster(
  id: string,
  patch: PosterPatch,
  uid: string,
): Promise<void> {
  const ref = await ownedPosterRef(id, uid);
  await ref.set(
    { ...patch, updated: new Date().toISOString() },
    { merge: true },
  );
}

/** Deletes a poster the user owns. */
export async function deletePoster(id: string, uid: string): Promise<void> {
  const ref = await ownedPosterRef(id, uid);
  await ref.delete();
}
