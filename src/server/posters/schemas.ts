import { z } from "zod";
import {
  findPosterLayout,
  POSTER_LAYOUTS,
} from "../../features/posters/layouts/names";

const safeId = z.string().regex(/^[A-Za-z0-9_-]+$/, "unsafe ID");

/** A Firestore document ID from a URL. */
export const PosterIdSchema = z.string().regex(/^[A-Za-z0-9]{1,64}$/);

/** POST /api/posters: a new poster for a layout and route. */
export const CreatePosterSchema = z.object({
  layout: z
    .string()
    .transform((name) => findPosterLayout(name))
    .pipe(z.enum(POSTER_LAYOUTS, "unknown layout")),
  routeId: safeId,
});
export type CreatePosterInput = z.infer<typeof CreatePosterSchema>;

export {
  type PosterPatch,
  PosterPatchSchema,
} from "../../features/posters/model";
