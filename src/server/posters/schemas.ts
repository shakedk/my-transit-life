import { z } from "zod";
import { findPosterLayout } from "../../features/posters/layouts/names";

const safeId = z.string().regex(/^[A-Za-z0-9_-]+$/, "unsafe ID");

/** A Firestore document ID from a URL. */
export const PosterIdSchema = z.string().regex(/^[A-Za-z0-9]{1,64}$/);

/** POST /api/poster. Only these fields are stored; others are dropped. */
export const CreatePosterSchema = z.object({
  posterType: z
    .string()
    .refine((name) => findPosterLayout(name) !== undefined, "unknown layout"),
  routeID: safeId,
});
export type CreatePosterInput = z.infer<typeof CreatePosterSchema>;

/** Fields a client may not set with PUT. */
const PROTECTED_FIELDS = ["slug", "ownerId", "created", "updated"] as const;

/**
 * PUT /api/poster/[id]: a partial update. The poster fields are free-form
 * until the data model work (round 5), but the body must be an object and
 * may not set the protected fields.
 */
export const PosterPatchSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (patch) => PROTECTED_FIELDS.every((field) => !(field in patch)),
    `may not set ${PROTECTED_FIELDS.join(", ")}`,
  );
export type PosterPatchInput = z.infer<typeof PosterPatchSchema>;
