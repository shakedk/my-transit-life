import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { apiFetch } from "../../lib/api/apiFetch";
import { posterSlug } from "./utils";

/** A poster document as the API returns it. Fields are loose until round 5. */
export type PosterDoc = Record<string, unknown> & {
  stops?: Record<string, Record<string, unknown>>;
  patterns?: Record<string, { toDisplay?: unknown }>;
};

/** A partial poster update. The server merges it into the stored document. */
export type PosterPatch = Record<string, unknown>;

export const posterKeys = {
  id: (posterType: string, routeID: string) =>
    ["posterId", posterSlug(posterType, routeID)] as const,
  doc: (posterID: string) => ["poster", posterID] as const,
};

/**
 * Finds the poster for a layout and route, and creates it first if needed.
 * (The create call is idempotent: the server skips it when the slug exists.)
 */
export function usePosterId(posterType?: string, routeID?: string) {
  return useQuery({
    queryKey: posterKeys.id(posterType ?? "", routeID ?? ""),
    enabled: Boolean(posterType && routeID),
    queryFn: async ({ signal }) => {
      const slug = posterSlug(posterType ?? "", routeID ?? "");
      await apiFetch("/api/poster", {
        method: "POST",
        json: { posterType, routeID, slug },
        signal,
      });
      const { posterID } = await apiFetch<{ posterID: string }>(
        `/api/poster/getBySlug?slug=${encodeURIComponent(slug)}`,
        { signal },
      );
      return posterID;
    },
  });
}

export function usePoster(posterID?: string | null) {
  return useQuery({
    queryKey: posterKeys.doc(posterID ?? ""),
    enabled: Boolean(posterID),
    queryFn: ({ signal }) =>
      apiFetch<PosterDoc>(`/api/poster/${posterID}`, { signal }),
  });
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Merges like Firestore's `set(..., { merge: true })`: nested maps merge. */
export function mergePosterPatch<T extends Record<string, unknown>>(
  target: T,
  patch: PosterPatch,
): T {
  const result: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    result[key] =
      isPlainObject(current) && isPlainObject(value)
        ? mergePosterPatch(current, value)
        : value;
  }
  return result as T;
}

export const savePosterMutationKey = ["savePoster"] as const;

function applyToCache(
  queryClient: QueryClient,
  posterID: string,
  patch: PosterPatch,
) {
  queryClient.setQueryData<PosterDoc>(posterKeys.doc(posterID), (old) =>
    old ? mergePosterPatch(old, patch) : old,
  );
}

/**
 * Saves partial updates to one poster. Saves for the same poster run one at
 * a time, in call order, so an older save can't overwrite a newer one.
 */
export function useSavePoster(posterID?: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: savePosterMutationKey,
    scope: { id: `poster-${posterID}` },
    mutationFn: (patch: PosterPatch) =>
      apiFetch(`/api/poster/${posterID}`, { method: "PUT", json: patch }),
    onMutate: (patch) => {
      // Keep the cache in step, so a remounted component reads the new values.
      if (posterID) applyToCache(queryClient, posterID, patch);
    },
    onError: (error) => {
      console.error("Saving the poster failed", error);
    },
  });
}
