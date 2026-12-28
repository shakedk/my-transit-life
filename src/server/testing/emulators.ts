/** Helpers for tests that run against the Firebase emulators. */

export const PROJECT_ID = process.env.GCLOUD_PROJECT ?? "demo-transitlife";

const authHost = () => {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!host) throw new Error("run this through `firebase emulators:exec`");
  return host;
};

/** Deletes every document in the Firestore emulator. */
export async function clearFirestore() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("run this through `firebase emulators:exec`");
  await fetch(
    `http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: "DELETE" },
  );
}

/** Deletes every user in the Auth emulator. */
export async function clearAuth() {
  await fetch(
    `http://${authHost()}/emulator/v1/projects/${PROJECT_ID}/accounts`,
    { method: "DELETE" },
  );
}

/** Creates an email/password user in the Auth emulator; returns a fresh ID token. */
export async function signUp(
  email: string,
): Promise<{ uid: string; idToken: string }> {
  const response = await fetch(
    `http://${authHost()}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password: "password1",
        returnSecureToken: true,
      }),
    },
  );
  const body = (await response.json()) as { localId: string; idToken: string };
  return { uid: body.localId, idToken: body.idToken };
}
