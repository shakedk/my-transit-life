import { z } from "zod";
import { readPatternSelection } from "./patterns";

/** A Firestore map key: a stop, pattern, or element ID. */
const key = z.string().min(1).max(200);

/** What the editor stores about one stop. Field names stay until round 6. */
export const StopEditSchema = z
  .object({
    toDisplay: z.boolean(),
    marker_lat: z.number(),
    marker_lon: z.number(),
    label_lat: z.number(),
    label_lon: z.number(),
    labelWidth: z.number(),
    labelHeight: z.number(),
    stopOriginalName: z.string(),
    stopModifiedName: z.string(),
  })
  .partial();
export type StopEdit = z.infer<typeof StopEditSchema>;

export const ElementPositionSchema = z.object({ x: z.number(), y: z.number() });
export const PatternChoiceSchema = z.object({ toDisplay: z.boolean() });

/** A poster as the app uses it. */
export interface Poster {
  id: string;
  ownerId?: string;
  layout?: string;
  routeId?: string;
  stops: Record<string, StopEdit>;
  patterns: Record<string, { toDisplay: boolean }>;
  elements: Record<string, { x: number; y: number }>;
  created?: string;
  updated?: string;
}

/**
 * A partial update from the editor (PUT). Only these maps may change; each
 * entry is merged into the stored one.
 */
export const PosterPatchSchema = z
  .object({
    stops: z.record(key, StopEditSchema),
    patterns: z.record(key, PatternChoiceSchema),
    elements: z.record(key, ElementPositionSchema),
  })
  .partial()
  .strict();
export type PosterPatch = z.infer<typeof PosterPatchSchema>;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const optionalString = (v: unknown) => (typeof v === "string" ? v : undefined);

/**
 * Reads a stored poster document, old shapes included:
 * `posterType`/`routeID` names, `element_<id>` keys, nested pattern values,
 * and stray fields (dropped).
 */
export function readPosterDoc(id: string, raw: unknown): Poster {
  const doc = isRecord(raw) ? raw : {};

  const stops: Poster["stops"] = {};
  if (isRecord(doc.stops)) {
    for (const [stopId, value] of Object.entries(doc.stops)) {
      if (!isRecord(value)) continue;
      // Keep the valid fields of a stop; drop the rest.
      const fields = Object.fromEntries(
        Object.entries(value).filter(([field, fieldValue]) => {
          const schema =
            StopEditSchema.shape[field as keyof typeof StopEditSchema.shape];
          return schema?.safeParse(fieldValue).success ?? false;
        }),
      );
      stops[stopId] = fields as StopEdit;
    }
  }

  const elements: Poster["elements"] = {};
  for (const [field, value] of Object.entries(doc)) {
    if (!field.startsWith("element_")) continue;
    const parsed = ElementPositionSchema.safeParse(value);
    if (parsed.success) elements[field.slice("element_".length)] = parsed.data;
  }
  if (isRecord(doc.elements)) {
    for (const [elementId, value] of Object.entries(doc.elements)) {
      const parsed = ElementPositionSchema.safeParse(value);
      if (parsed.success) elements[elementId] = parsed.data;
    }
  }

  return {
    id,
    ownerId: optionalString(doc.ownerId),
    layout: optionalString(doc.layout) ?? optionalString(doc.posterType),
    routeId: optionalString(doc.routeId) ?? optionalString(doc.routeID),
    stops,
    patterns: readPatternSelection(doc.patterns),
    elements,
    created: optionalString(doc.created),
    updated: optionalString(doc.updated),
  };
}
