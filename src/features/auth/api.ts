"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/api/apiFetch";

export interface SessionUser {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
}

const sessionKey = ["session"] as const;

export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) =>
      apiFetch<{ user: SessionUser | null }>("/api/session", { signal }).then(
        (body) => body.user,
      ),
  });
}

/** Signs in with Google in a popup, then starts a server session. */
export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const [
        { GoogleAuthProvider, signInWithPopup, signOut },
        { getClientAuth },
      ] = await Promise.all([
        import("firebase/auth"),
        import("../../lib/firebase/client"),
      ]);
      const auth = await getClientAuth();
      const credential = await signInWithPopup(auth, new GoogleAuthProvider());
      const idToken = await credential.user.getIdToken();
      await apiFetch("/api/session", { method: "POST", json: { idToken } });
      // The cookie holds the session now; the browser SDK keeps no state.
      await signOut(auth);
    },
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch("/api/session", { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
