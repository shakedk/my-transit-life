import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  type App,
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from "firebase-admin/app";
import { type Firestore, getFirestore } from "firebase-admin/firestore";

/** The service account: a local key file in development, env vars elsewhere. */
function serviceAccount(): ServiceAccount {
  if (process.env.NODE_ENV === "development") {
    const keyFile = path.join(
      process.cwd(),
      "src/lib/db/serviceAccountKey.json",
    );
    const key = JSON.parse(readFileSync(keyFile, "utf8"));
    return {
      projectId: key.project_id,
      clientEmail: key.client_email,
      privateKey: key.private_key,
    };
  }
  return {
    projectId: process.env.SERVICE_ACCOUNT_PROJECT_ID,
    clientEmail: process.env.SERVICE_ACCOUNT_CLIENT_EMAIL,
    // Env vars often hold the key with escaped newlines.
    privateKey: process.env.SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  };
}

/** The Admin SDK app. Starts on first use. */
export function getAdminApp(): App {
  return getApps()[0] ?? initializeApp({ credential: cert(serviceAccount()) });
}

/** The Firestore database. */
export function getDb(): Firestore {
  return getFirestore(getAdminApp());
}
