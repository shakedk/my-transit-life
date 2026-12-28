import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  type App,
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";
import { type Firestore, getFirestore } from "firebase-admin/firestore";

const DEV_KEY_FILE = path.join(
  process.cwd(),
  "src/lib/db/serviceAccountKey.json",
);

/**
 * How the server signs in to Google, in this order: the local key file (for
 * development), the SERVICE_ACCOUNT_* env vars, or Application Default
 * Credentials (Firebase App Hosting and other Google runtimes).
 */
function credential() {
  if (existsSync(DEV_KEY_FILE)) {
    const key = JSON.parse(readFileSync(DEV_KEY_FILE, "utf8"));
    return cert({
      projectId: key.project_id,
      clientEmail: key.client_email,
      privateKey: key.private_key,
    });
  }
  if (process.env.SERVICE_ACCOUNT_PRIVATE_KEY) {
    return cert({
      projectId: process.env.SERVICE_ACCOUNT_PROJECT_ID,
      clientEmail: process.env.SERVICE_ACCOUNT_CLIENT_EMAIL,
      // Env vars often hold the key with escaped newlines.
      privateKey: process.env.SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, "\n"),
    });
  }
  return applicationDefault();
}

/** The Admin SDK app. Starts on first use. */
export function getAdminApp(): App {
  return getApps()[0] ?? initializeApp({ credential: credential() });
}

/** The Firestore database. */
export function getDb(): Firestore {
  return getFirestore(getAdminApp());
}
