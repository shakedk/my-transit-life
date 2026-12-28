/**
 * Moves every stored poster to the current shape and gives posters without
 * an owner to one user. See planPosterMigration for the changes.
 *
 *   pnpm migrate:posters                          # dry run: reads, writes nothing
 *   pnpm migrate:posters --apply --owner-email you@example.com
 *
 * --apply first saves every poster to backups/posters-<time>.json (gitignored).
 * The owner must have signed in to the app once, so that their account exists.
 * Credentials: src/lib/db/serviceAccountKey.json, or Application Default
 * Credentials when that file is missing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { planPosterMigration } from "../src/features/posters/migrate";

const { values } = parseArgs({
  options: {
    apply: { type: "boolean", default: false },
    "owner-email": { type: "string" },
    "owner-uid": { type: "string" },
  },
});

const keyFile = path.join(process.cwd(), "src/lib/db/serviceAccountKey.json");
if (getApps().length === 0) {
  initializeApp({
    credential: existsSync(keyFile)
      ? cert(JSON.parse(readFileSync(keyFile, "utf8")))
      : applicationDefault(),
  });
}

async function ownerUid(): Promise<string> {
  if (values["owner-uid"]) return values["owner-uid"];
  if (values["owner-email"]) {
    const user = await getAuth().getUserByEmail(values["owner-email"]);
    return user.uid;
  }
  if (values.apply) {
    throw new Error("--apply needs --owner-email or --owner-uid");
  }
  return "<owner>";
}

const owner = await ownerUid();
const snapshot = await getFirestore().collection("posters").get();
const plans = snapshot.docs.map((doc) => ({
  doc,
  plan: planPosterMigration(doc.id, doc.data(), owner),
}));

const tally = new Map<string, number>();
const skipped = new Map<string, number>();
let toWrite = 0;
for (const { plan } of plans) {
  if (plan.action === "skip") {
    skipped.set(plan.reason, (skipped.get(plan.reason) ?? 0) + 1);
    continue;
  }
  if (plan.changes.length === 0) continue;
  toWrite += 1;
  for (const change of plan.changes) {
    tally.set(change, (tally.get(change) ?? 0) + 1);
  }
}
console.log(`${snapshot.size} posters; ${toWrite} to change.`);
for (const [change, count] of tally) console.log(`  ${change}: ${count}`);
console.log("Skipped (left as they are):");
for (const [reason, count] of skipped) console.log(`  ${reason}: ${count}`);

if (!values.apply) {
  console.log("Dry run: nothing written. Add --apply to write.");
  process.exit(0);
}

const backupDir = path.join(process.cwd(), "backups");
mkdirSync(backupDir, { recursive: true });
const backupFile = path.join(
  backupDir,
  `posters-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
);
writeFileSync(
  backupFile,
  JSON.stringify(
    Object.fromEntries(snapshot.docs.map((doc) => [doc.id, doc.data()])),
    null,
    1,
  ),
);
console.log(`Backup: ${backupFile}`);

const batch = getFirestore().batch();
for (const { doc, plan } of plans) {
  if (plan.action === "write" && plan.changes.length > 0) {
    batch.set(doc.ref, plan.doc);
  }
}
await batch.commit();
console.log(`Wrote ${toWrite} posters.`);
process.exit(0);
