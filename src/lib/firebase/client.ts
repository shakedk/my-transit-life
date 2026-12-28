import { type FirebaseApp, getApps, initializeApp } from "firebase/app";
import { type Auth, getAuth, inMemoryPersistence } from "firebase/auth";

import { publicEnv } from "../../config/env";

function app(): FirebaseApp {
  return getApps()[0] ?? initializeApp(publicEnv.firebase);
}

/**
 * Firebase Auth for the browser. It keeps nothing in storage: the server's
 * httpOnly session cookie is the only sign-in state.
 */
export async function getClientAuth(): Promise<Auth> {
  const auth = getAuth(app());
  await auth.setPersistence(inMemoryPersistence);
  return auth;
}
