import "server-only";
import { type Poster, readPosterDoc } from "../../features/posters/model";
import { posterSlug } from "../../features/posters/slug";
import { getDb } from "../db";
import { HttpError } from "../http";
import type { CreatePosterInput, PosterPatch } from "./schemas";

const posters = () => getDb().collection("posters");

/**
 * The ID of the poster that an old link (`?posterType=&routeID=`) points to,
 * or null. Old posters have a slug; new ones don't.
 */
export async function findLegacyPosterId(
  posterType: string,
  routeID: string,
): Promise<string | null> {
  const slug = posterSlug(posterType, routeID);
  const existing = await posters().where("slug", "==", slug).limit(1).get();
  return existing.docs[0]?.id ?? null;
}

/** Creates a poster owned by `ownerId`. Returns its ID. */
export async function createPoster(
  input: CreatePosterInput,
  ownerId: string,
): Promise<string> {
  const now = new Date().toISOString();
  const { id } = await posters().add({
    layout: input.layout,
    routeId: input.routeId,
    ownerId,
    created: now,
    updated: now,
  });
  return id;
}

/** The posters a user owns, newest change first. */
export async function listPostersOf(ownerId: string): Promise<Poster[]> {
  const snapshot = await posters().where("ownerId", "==", ownerId).get();
  return snapshot.docs
    .map((doc) => readPosterDoc(doc.id, doc.data()))
    .sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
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
