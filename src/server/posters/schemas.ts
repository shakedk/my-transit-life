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

export {
  type PosterPatch,
  PosterPatchSchema,
} from "../../features/posters/model";
