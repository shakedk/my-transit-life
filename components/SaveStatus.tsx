"use client";

import { useMutationState } from "@tanstack/react-query";
import { Text } from "theme-ui";
import { savePosterMutationKey } from "../src/features/posters/api";
import { ApiError } from "../src/lib/api/apiFetch";

/** Tells the user when edits were not saved. */
export default function SaveStatus() {
  const failures = useMutationState({
    filters: { mutationKey: savePosterMutationKey, status: "error" },
    select: (mutation) => mutation.state.error,
  });
  if (failures.length === 0) return null;
  const needsSignIn = failures.some(
    (error) => error instanceof ApiError && error.status === 401,
  );
  return (
    <Text sx={{ color: "primary", fontWeight: "bold" }}>
      {needsSignIn
        ? "Sign in to save your changes."
        : "Some changes were not saved."}
    </Text>
  );
}
