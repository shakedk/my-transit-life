import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { apiFetch } from "../../lib/api/apiFetch";
import type { Poster, PosterPatch } from "./model";

export type { Poster, PosterPatch } from "./model";

export const posterKeys = {
  doc: (posterID: string) => ["poster", posterID] as const,
};

/** Creates a poster owned by the signed-in user. Resolves to its ID. */
export function useCreatePoster() {
  return useMutation({
    mutationFn: (input: { layout: string; routeId: string }) =>
      apiFetch<{ id: string }>("/api/posters", {
        method: "POST",
        json: input,
      }).then((body) => body.id),
  });
}

export function usePoster(posterID?: string | null) {
  return useQuery({
    queryKey: posterKeys.doc(posterID ?? ""),
    enabled: Boolean(posterID),
    queryFn: ({ signal }) =>
      apiFetch<Poster>(`/api/posters/${posterID}`, { signal }),
  });
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Merges like Firestore's `set(..., { merge: true })`: nested maps merge. */
export function mergePosterPatch<T extends object>(
  target: T,
  patch: Record<string, unknown>,
): T {
  const result: Record<string, unknown> = {
    ...(target as Record<string, unknown>),
  };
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
  queryClient.setQueryData<Poster>(posterKeys.doc(posterID), (old) =>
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
      apiFetch(`/api/posters/${posterID}`, { method: "PUT", json: patch }),
    onMutate: (patch) => {
      // Keep the cache in step, so a remounted component reads the new values.
      if (posterID) applyToCache(queryClient, posterID, patch);
    },
    onError: (error) => {
      console.error("Saving the poster failed", error);
    },
  });
}
